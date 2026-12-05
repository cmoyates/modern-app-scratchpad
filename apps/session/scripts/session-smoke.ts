import { NodeRuntime } from "@effect/platform-node";
// Two-participant check of a live session against a running web app (#28,
// #39): signs in, starts a session on a new attempt, invites a viewer and
// joins as one, opens both sockets and drives them. One line per check: ids,
// outcomes and timings only (never a credential, invitation or URL).
//
//   bun run smoke [baseUrl] [--taps N --every SECONDS] [--end save|discard|complete] [--await-timeout]
//   bun run smoke [baseUrl] --create-attempt
//
// `--create-attempt` only makes a `created` attempt and prints
// `attempt <id>`, for opening its presenter screen in a browser (the web app
// has no screen that creates one yet). It creates the account first if the
// database has none (a fresh `alchemy dev` stage).
//
// Defaults: http://localhost:3000 (`bun run dev`) and the local test account
// (SMOKE_EMAIL / SMOKE_PASSWORD override it). With `--taps`, the viewer then
// taps every SECONDS: a scripted session for measuring DO duration and rows.
// `--end` picks how the presenter ends it (default save) and checks D1 after
// finalization (#40); `--await-timeout` then waits out the resume window of
// a session nobody joined (10+ min).
import { AssessorRpc, assessorRpcPath } from "@repo/contracts/assessor-rpc";
import {
  RedeemInvitationResponseSchema,
  RedeemRefusedResponseSchema,
} from "@repo/contracts/session-control";
import {
  SessionClientMessageJson,
  SessionServerMessageJson,
  sessionSubprotocol,
} from "@repo/contracts/session-socket";
import type {
  SessionClientMessage,
  SessionServerMessage,
} from "@repo/contracts/session-socket";
import type { NormalizedRect } from "@repo/domain/assessment-geometry";
import {
  Config,
  Console,
  Deferred,
  Duration,
  Effect,
  Layer,
  Option,
  Predicate,
  Queue,
  Schema,
} from "effect";
import { SecureRandom } from "effect/crypto";
import {
  Cookies,
  FetchHttpClient,
  HttpClient,
  HttpClientRequest,
} from "effect/http";
import { RpcClient, RpcSerialization } from "effect/rpc";
import * as Socket from "effect/socket/Socket";

import { resumeWindow } from "../src/session-lifetime";

const flagValue = (name: string) => {
  const index = process.argv.indexOf(`--${name}`);

  return index === -1 ? undefined : process.argv[index + 1];
};

const firstPositional = process.argv
  .slice(2)
  .find(
    (arg: string, index: number, args: string[]) =>
      !arg.startsWith("--") && args[index - 1]?.startsWith("--") !== true
  );

const baseUrl = firstPositional ?? "http://localhost:3000";
const timedTaps = Number(flagValue("taps") ?? "0");
const tapEvery = Duration.seconds(Number(flagValue("every") ?? "20"));
const replyTimeout = Duration.seconds(10);

// How the presenter ends the session (#40), and the status D1 then has.
const endings = ["save", "discard", "complete"] as const;

const ending =
  endings.find((candidate) => candidate === flagValue("end")) ?? "save";

const expectedStatus = {
  complete: "completed",
  discard: "discarded",
  save: "incomplete",
} as const;

// Also wait out the resume window of a session nobody joined (10+ min).
const awaitTimeout = process.argv.includes("--await-timeout");

const createAttemptOnly = process.argv.includes("--create-attempt");

const encodeClientMessage = Schema.encodeEffect(SessionClientMessageJson);

const decodeServerMessage = Schema.decodeUnknownEffect(
  SessionServerMessageJson
);

let failures = 0;

const check = (name: string, passed: boolean, detail = "") => {
  if (!passed) {
    failures += 1;
  }

  return Console.log(
    `${passed ? "PASS" : "FAIL"} ${name}${detail === "" ? "" : ` (${detail})`}`
  );
};

const isOk = (status: number) => status >= 200 && status < 300;

const smokeAccount = Effect.gen(function* smokeAccount() {
  const email = yield* Config.String("SMOKE_EMAIL").pipe(
    Config.withDefault("subjects-check@example.test")
  );

  const password = yield* Config.String("SMOKE_PASSWORD").pipe(
    Config.withDefault("local-only-check-1")
  );

  return { email, password };
});

// Better Auth's email sign-in and sign-up bodies (sign-up adds `name`).
interface EmailAuthBody {
  readonly email: string;
  readonly password: string;
  readonly name?: string;
}

const postAuth = (
  path: "sign-in/email" | "sign-up/email",
  body: EmailAuthBody
) =>
  HttpClient.execute(
    HttpClientRequest.post(`${baseUrl}/api/auth/${path}`).pipe(
      HttpClientRequest.setHeader("origin", baseUrl),
      HttpClientRequest.bodyJsonUnsafe(body)
    )
  );

const signIn = Effect.gen(function* signIn() {
  const { email, password } = yield* smokeAccount;
  const firstTry = yield* postAuth("sign-in/email", { email, password });

  // An unknown account on a fresh local database: create it (signs in too).
  const response =
    createAttemptOnly && firstTry.status === 401
      ? yield* postAuth("sign-up/email", { email, name: "Smoke", password })
      : firstTry;

  if (!isOk(response.status)) {
    return yield* Effect.die(new Error(`Sign-in answered ${response.status}`));
  }

  return Cookies.toCookieHeader(response.cookies);
});

// The signed-in assessor's RPC client (scoped).
const makeAssessor = (cookie: string) => {
  const transport = RpcClient.layerProtocolHttp({
    transformClient: HttpClient.mapRequest(
      HttpClientRequest.setHeader("cookie", cookie)
    ),
    url: `${baseUrl}${assessorRpcPath}`,
  }).pipe(Layer.provide(RpcSerialization.layerJson));

  return RpcClient.make(AssessorRpc).pipe(Effect.provide(transport));
};

type Assessor = Effect.Success<ReturnType<typeof makeAssessor>>;

// A new attempt on the account's first subject (made if there is none), on
// the first library assessment.
const newAttempt = Effect.fn("newAttempt")(function* newAttempt(
  client: Assessor
) {
  const [listed] = yield* client.listSubjects({});

  const subject =
    listed ?? (yield* client.createSubject({ displayName: "Smoke" }));

  const [assessment] = yield* client.listAssessments();

  if (assessment === undefined) {
    return yield* Effect.die(new Error("The library is empty"));
  }

  const attempt = yield* client.createAttempt({
    definitionId: assessment.id,
    definitionVersion: assessment.latestVersion,
    subjectId: subject.id,
  });

  return attempt.id;
});

// A new attempt's session.
const startSession = Effect.fn("startSession")(function* startSession(
  client: Assessor
) {
  const attemptId = yield* newAttempt(client);
  const session = yield* client.startAttemptSession({ id: attemptId });

  return { ...session, attemptId };
});

const decodeJoined = Schema.decodeUnknownEffect(RedeemInvitationResponseSchema);
const decodeRefused = Schema.decodeUnknownEffect(RedeemRefusedResponseSchema);

// The join page's Join button: the credential, or the refusal.
const join = Effect.fn("join")(function* join(invitation: string) {
  const response = yield* HttpClient.execute(
    HttpClientRequest.post(`${baseUrl}/api/join`).pipe(
      HttpClientRequest.bodyJsonUnsafe({ invitation })
    )
  );

  const body = yield* response.json;

  return isOk(response.status)
    ? { _tag: "Joined" as const, seat: yield* decodeJoined(body) }
    : {
        _tag: "Refused" as const,
        refusal: (yield* decodeRefused(body)).refusal,
      };
});

const joinedSeat = Effect.fn("joinedSeat")(function* joinedSeat(
  invitation: string
) {
  const joined = yield* join(invitation);

  if (joined._tag === "Refused") {
    return yield* Effect.die(new Error(`Join refused: ${joined.refusal}`));
  }

  return joined.seat;
});

const hasTag = <T extends SessionServerMessage["_tag"]>(
  message: SessionServerMessage,
  tag: T
): message is Extract<SessionServerMessage, { _tag: T }> =>
  message._tag === tag;

// One participant's socket: decoded messages in a queue, read in order.
const connect = Effect.fn("connect")(function* connect(
  url: string,
  credential: string
) {
  const socket = yield* Socket.makeWebSocket(url, {
    protocols: [sessionSubprotocol, credential],
  });

  const inbox = yield* Queue.unbounded<SessionServerMessage>();
  // Opens the socket; fails when the upgrade is refused.
  const reader = yield* socket.reader;
  const writer = yield* socket.writer;
  const textDecoder = new TextDecoder();

  const receive = (frame: Uint8Array | string) => {
    const text = Predicate.isString(frame) ? frame : textDecoder.decode(frame);

    return text === "pong"
      ? Effect.void
      : decodeServerMessage(text).pipe(
          Effect.flatMap((message) => Queue.offer(inbox, message)),
          Effect.asVoid
        );
  };

  // The code the server closed the socket with, once it does.
  const closed = yield* Deferred.make<number>();

  yield* Effect.gen(function* receiveBatch() {
    for (const frame of yield* reader.pull) {
      yield* receive(frame);
    }
  }).pipe(
    Effect.forever,
    Effect.catchTag("SocketError", (socketError) =>
      Deferred.succeed(
        closed,
        socketError.reason._tag === "SocketCloseError"
          ? socketError.reason.code
          : 0
      )
    ),
    Effect.forkScoped
  );

  const write = (text: string) => writer.write(text);

  const send = (message: SessionClientMessage) =>
    encodeClientMessage(message).pipe(Effect.flatMap(write));

  // Skips other messages until one with `tag` arrives.
  const next = <T extends SessionServerMessage["_tag"]>(tag: T) =>
    Effect.gen(function* awaitMessage() {
      for (;;) {
        const message = yield* Queue.take(inbox);

        if (hasTag(message, tag)) {
          return message;
        }
      }
    }).pipe(Effect.timeout(replyTimeout));

  const closeCode = Deferred.await(closed).pipe(
    Effect.timeout(replyTimeout),
    Effect.option,
    Effect.map(Option.getOrElse(() => -1))
  );

  return { closeCode, next, send, write };
});

// The code a socket with this credential is closed with right away: a dead
// seat (revoked, ended) is told why, so a browser stops retrying.
const deadSeatCloseCode = (url: string, credential: string) =>
  connect(url, credential).pipe(
    Effect.flatMap((socket) => socket.closeCode),
    Effect.scoped
  );

// Whether a socket with this credential is refused (at the upgrade, or
// closed right after).
const connectOutcome = (url: string, credential: string) =>
  connect(url, credential).pipe(
    Effect.flatMap((socket) => socket.send({ _tag: "Hello" })),
    Effect.andThen(Effect.sleep(Duration.seconds(1))),
    Effect.as("opened"),
    Effect.catchCause(() => Effect.succeed("refused")),
    Effect.scoped
  );

const centerOf = (rect: NormalizedRect) => ({
  x: rect.x + rect.width / 2,
  y: rect.y + rect.height / 2,
});

const timed = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.timed(effect).pipe(
    Effect.map(([duration, result]) => ({
      millis: Math.round(Duration.toMillis(duration)),
      result,
    }))
  );

type Participant = Effect.Success<ReturnType<typeof connect>>;

// The presenter ends the session the chosen way (`--end`).
const endSession = Effect.fn("endSession")(function* endSession(
  presenter: Participant,
  fromRevision: number
) {
  const random = yield* SecureRandom.SecureRandom;

  if (ending !== "complete") {
    return yield* presenter.send({
      _tag: "Command",
      command: {
        _tag: ending === "discard" ? "ExitWithoutSaving" : "SaveAndExit",
        commandId: yield* random.uuidV4(),
      },
    });
  }

  // `Next` past the last question completes it. Each step asks for the
  // current view (`Hello`), skipping older ones still queued.
  let revision = fromRevision;

  for (;;) {
    yield* presenter.send({ _tag: "Hello" });

    let latest = yield* presenter.next("PresenterView");

    while (latest.view.revision < revision) {
      latest = yield* presenter.next("PresenterView");
    }

    if (latest.view.status !== "active") {
      return;
    }

    yield* presenter.send({
      _tag: "Command",
      command: {
        _tag: "Next",
        commandId: yield* random.uuidV4(),
        questionId: latest.view.question.id,
      },
    });
    ({ revision } = yield* presenter.next("Accepted"));
  }
});

// Finalization (#40): saved to D1, then the presenter is closed too.
const awaitSaved = Effect.fn("awaitSaved")(function* awaitSaved(
  presenter: Participant
) {
  for (;;) {
    const { state } = yield* presenter.next("Finalization");

    if (state === "saved") {
      return state;
    }
  }
});

// A session never joined: its resume window ends it.
const checkTimedOut = Effect.fn("checkTimedOut")(function* checkTimedOut(
  assessor: Assessor,
  attemptId: string
) {
  yield* Console.log("waiting out the other session's resume window…");
  yield* Effect.sleep(Duration.sum(resumeWindow, Duration.seconds(15)));

  const timedOut = yield* assessor.getAttempt({ id: attemptId });

  yield* check(
    "an unjoined session times out into incomplete",
    timedOut.status === "incomplete",
    timedOut.status
  );
});

const program = Effect.gen(function* smoke() {
  const assessor = yield* makeAssessor(yield* signIn);

  if (createAttemptOnly) {
    return yield* Console.log(`attempt ${yield* newAttempt(assessor)}`);
  }

  const session = yield* startSession(assessor);
  const url = `${baseUrl.replace(/^http/u, "ws")}/api/session/${session.sessionId}`;

  yield* check("session started", true, session.sessionId);

  const { invitation } = yield* assessor.inviteAttemptViewer({
    id: session.attemptId,
  });

  // What a link previewer does: fetch the join URL. Nothing is redeemed.
  const preview = yield* HttpClient.get(`${baseUrl}/join#${invitation}`);
  const getJoin = yield* HttpClient.get(`${baseUrl}/api/join`);

  // `/api/join` handles POST only: a GET falls through to the app's HTML
  // shell, never a credential. The Join below still succeeds, so neither GET
  // used the invitation up.
  const getJoinType = getJoin.headers["content-type"] ?? "";

  yield* check(
    "a GET of the link or the join endpoint binds nothing",
    isOk(preview.status) && !getJoinType.includes("json"),
    `page ${preview.status}, GET /api/join ${getJoin.status} ${getJoinType}`
  );

  const seat = yield* joinedSeat(invitation);

  yield* check(
    "join exchanges the invitation",
    seat.sessionId === session.sessionId
  );

  const [secondBrowser, forgedInvitation] = yield* Effect.all(
    [join(invitation), join(`${invitation}x`)],
    { concurrency: 1 }
  );

  yield* check(
    "a second browser is refused",
    secondBrowser._tag === "Refused" && secondBrowser.refusal === "already_used"
  );
  yield* check(
    "a forged invitation is refused",
    forgedInvitation._tag === "Refused" &&
      forgedInvitation.refusal === "invalid"
  );

  const presenter = yield* connect(url, session.presenterCredential);
  const viewer = yield* connect(url, seat.credential);

  yield* presenter.send({ _tag: "Hello" });
  yield* viewer.send({ _tag: "Hello" });

  const presenterHello = yield* presenter.next("PresenterView");
  const viewerHello = yield* viewer.next("ViewerView");

  yield* check(
    "hello views agree",
    presenterHello.view.revision === viewerHello.view.revision,
    `revision ${presenterHello.view.revision}`
  );

  const forged = yield* connectOutcome(url, `${seat.credential}x`);

  yield* check("forged credential refused", forged === "refused", forged);

  // A genuine credential for this session, offered to another live session.
  const otherSession = yield* startSession(assessor);
  const otherUrl = url.replace(session.sessionId, otherSession.sessionId);
  const crossSession = yield* connectOutcome(otherUrl, seat.credential);

  yield* check(
    "another session's credential refused",
    crossSession === "refused",
    crossSession
  );

  // A stimulus of this session's assessment, signed by the session; any
  // other asset is refused.
  const { assetId } = viewerHello.view.question.stimulus;

  yield* viewer.send({ _tag: "StimulusRequest", assetId });

  const stimulus = yield* viewer.next("Stimulus");

  const image = yield* HttpClient.get(new URL(stimulus.url, baseUrl));

  yield* check(
    "a session stimulus URL is issued and serves the image",
    isOk(image.status) && image.headers["content-type"] === "image/webp",
    `${image.status}`
  );

  yield* viewer.send({ _tag: "StimulusRequest", assetId: "not-in-session" });
  yield* viewer.next("BadMessage");
  yield* check("another asset's URL is refused", true);

  const { question } = presenterHello.view;
  const [firstRegion] = question.regions;

  const random = yield* SecureRandom.SecureRandom;

  const tap = {
    _tag: "Tap",
    commandId: yield* random.uuidV4(),
    point: firstRegion ? centerOf(firstRegion.rect) : { x: 0.5, y: 0.5 },
    // The viewer names the question from its own view.
    questionId: viewerHello.view.question.id,
  } as const;

  const { millis, result: accepted } = yield* timed(
    viewer
      .send({ _tag: "Command", command: tap })
      .pipe(Effect.andThen(viewer.next("Accepted")))
  );

  const seen = yield* presenter.next("PresenterView");

  yield* check(
    "viewer tap accepted",
    accepted.revision === presenterHello.view.revision + 1,
    `${millis} ms`
  );
  yield* check(
    "presenter saw the tap live",
    seen.view.answer?.commandId === tap.commandId
  );

  yield* viewer.send({ _tag: "Command", command: tap });

  const retried = yield* viewer.next("Accepted");

  yield* check(
    "duplicate accepted, same revision",
    retried.revision === accepted.revision
  );

  const next = {
    _tag: "Next",
    commandId: yield* random.uuidV4(),
    questionId: question.id,
  } as const;

  yield* viewer.send({ _tag: "Command", command: next });

  const refused = yield* viewer.next("Rejected");

  yield* check("viewer can't advance", refused.reason === "not_permitted");

  yield* presenter.send({ _tag: "Command", command: next });

  const advanced = yield* viewer.next("ViewerView");

  yield* check(
    "next pushed to the viewer",
    advanced.view.revision > accepted.revision,
    `question ${advanced.view.questionIndex + 1}`
  );

  yield* presenter.send({ _tag: "Signal", payload: "offer-placeholder" });

  const relayed = yield* viewer.next("Signal");

  yield* check("signal relayed", relayed.payload === "offer-placeholder");

  yield* viewer.write("not json");
  yield* viewer.next("BadMessage");
  yield* check("bad frame answered", true);

  const current = yield* presenter.next("PresenterView");

  // "Issue a new link": the old seat's socket is closed and its credential
  // refused; the new link joins on another device.
  const newLink = yield* assessor.inviteAttemptViewer({
    id: session.attemptId,
  });

  yield* check(
    "a new link closes the old seat's socket",
    (yield* viewer.closeCode) === 4403
  );
  yield* check(
    "the old seat's credential is closed at once with 4403",
    (yield* deadSeatCloseCode(url, seat.credential)) === 4403
  );

  const newSeat = yield* joinedSeat(newLink.invitation);
  const newViewer = yield* connect(url, newSeat.credential);

  yield* newViewer.send({ _tag: "Hello" });
  yield* newViewer.next("ViewerView");
  yield* check("the new link joins another device", true);

  for (let index = 1; index <= timedTaps; index += 1) {
    yield* Effect.sleep(tapEvery);

    const timedTap = yield* timed(
      newViewer
        .send({
          _tag: "Command",
          command: {
            ...tap,
            commandId: yield* random.uuidV4(),
            questionId: current.view.question.id,
          },
        })
        .pipe(Effect.andThen(newViewer.next("Accepted")))
    );

    yield* check(
      `timed tap ${index}/${timedTaps}`,
      true,
      `${timedTap.millis} ms`
    );
  }

  // Ending the session puts the guest out for good.
  yield* endSession(presenter, current.view.revision);

  yield* check(
    "ending the session closes the guest's socket",
    (yield* newViewer.closeCode) === 4410
  );

  const finalization = yield* awaitSaved(presenter);
  const saved = yield* assessor.getAttempt({ id: session.attemptId });

  yield* check(
    `finalized: D1 has the ending (${ending})`,
    finalization === "saved" &&
      saved.status === expectedStatus[ending] &&
      (yield* presenter.closeCode) === 4410,
    saved.status
  );
  yield* check(
    "the presenter's credential is closed at once with 4410",
    (yield* deadSeatCloseCode(url, session.presenterCredential)) === 4410
  );

  const [afterEnd, inviteAfterEnd] = yield* Effect.all(
    [
      deadSeatCloseCode(url, newSeat.credential),
      assessor.inviteAttemptViewer({ id: session.attemptId }).pipe(Effect.flip),
    ],
    { concurrency: 1 }
  );

  yield* check(
    "after the end, the guest credential gets 4410 and new links are refused",
    afterEnd === 4410 && inviteAfterEnd._tag === "AttemptNotLiveError"
  );

  if (awaitTimeout) {
    yield* checkTimedOut(assessor, otherSession.attemptId);
  }

  return yield* failures > 0
    ? Effect.die(new Error(`${failures} check(s) failed`))
    : Effect.void;
});

// `runMain` reports a failure and sets the exit code.
NodeRuntime.runMain(
  program.pipe(
    Effect.scoped,
    Effect.provide([
      Socket.layerWebSocketConstructorGlobal,
      FetchHttpClient.layer,
      SecureRandom.layerWebCrypto,
    ])
  )
);

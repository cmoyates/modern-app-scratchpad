// Two-participant check of a live session against a running web app (#28):
// signs in, starts a session on a new attempt, opens a presenter and a viewer
// socket and drives them. One line per check: ids, outcomes and timings only.
//
//   bun run smoke [baseUrl] [--taps N --every SECONDS]
//
// Defaults: http://localhost:3000 (`bun run dev`) and the local test account
// (SMOKE_EMAIL / SMOKE_PASSWORD override it). With `--taps`, the viewer then
// taps every SECONDS: a scripted session for measuring DO duration and rows.
import { AssessorRpc, assessorRpcPath } from "@repo/contracts/assessor-rpc";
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
  Duration,
  Effect,
  Layer,
  Predicate,
  Queue,
  Schema,
} from "effect";
import { FetchHttpClient } from "effect/http";
import { RpcClient, RpcSerialization } from "effect/rpc";
import * as Socket from "effect/socket/Socket";

const flagValue = (name: string) => {
  const index = process.argv.indexOf(`--${name}`);

  return index === -1 ? undefined : process.argv[index + 1];
};

const firstPositional = process.argv
  .slice(2)
  .find(
    (arg: string, index: number, args: string[]) =>
      !arg.startsWith("--") && !args[index - 1]?.startsWith("--")
  );

const baseUrl = firstPositional ?? "http://localhost:3000";
const timedTaps = Number(flagValue("taps") ?? "0");
const tapEvery = Duration.seconds(Number(flagValue("every") ?? "20"));
const replyTimeout = Duration.seconds(10);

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

const signIn = Effect.gen(function* signIn() {
  const email = yield* Config.String("SMOKE_EMAIL").pipe(
    Config.withDefault("subjects-check@example.test")
  );

  const password = yield* Config.String("SMOKE_PASSWORD").pipe(
    Config.withDefault("local-only-check-1")
  );

  const response = yield* Effect.promise(() =>
    fetch(`${baseUrl}/api/auth/sign-in/email`, {
      body: JSON.stringify({ email, password }),
      headers: { "content-type": "application/json", origin: baseUrl },
      method: "POST",
    })
  );

  if (!response.ok) {
    return yield* Effect.die(new Error(`Sign-in answered ${response.status}`));
  }

  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
});

// A new attempt on the account's first subject (made if there is none), on
// the first library assessment, then its session.
const startSession = (cookie: string) => {
  const fetchWithCookie: typeof fetch = Object.assign(
    (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);

      headers.set("cookie", cookie);

      return fetch(input, { ...init, headers });
    },
    { preconnect: fetch.preconnect }
  );

  const transport = RpcClient.layerProtocolHttp({
    url: `${baseUrl}${assessorRpcPath}`,
  }).pipe(Layer.provide([RpcSerialization.layerJson, FetchHttpClient.layer]));

  return Effect.gen(function* startOnNewAttempt() {
    const client = yield* RpcClient.make(AssessorRpc);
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

    return yield* client.startAttemptSession({ id: attempt.id });
  }).pipe(
    Effect.provide(transport),
    Effect.provideService(FetchHttpClient.Fetch, fetchWithCookie)
  );
};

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

  yield* Effect.gen(function* receiveBatch() {
    for (const frame of yield* reader.pull) {
      yield* receive(frame);
    }
  }).pipe(Effect.forever, Effect.forkScoped);

  const write = (text: string) => writer.write(text);

  const send = (message: SessionClientMessage) =>
    encodeClientMessage(message).pipe(Effect.flatMap(write));

  // Skips other messages until one with `tag` arrives.
  const next = <T extends SessionServerMessage["_tag"]>(tag: T) =>
    Effect.gen(function* awaitMessage() {
      for (;;) {
        const message = yield* Queue.take(inbox);

        if (message._tag === tag) {
          // SAFETY: matched on `_tag` just above.
          return message as Extract<SessionServerMessage, { _tag: T }>;
        }
      }
    }).pipe(Effect.timeout(replyTimeout));

  return { next, send, write };
});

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

const program = Effect.gen(function* smoke() {
  const session = yield* startSession(yield* signIn);
  const url = `${baseUrl.replace(/^http/u, "ws")}/api/session/${session.sessionId}`;

  yield* check("session started", true, session.sessionId);

  const presenter = yield* connect(url, session.presenterCredential);
  const viewer = yield* connect(url, session.viewerCredential);

  yield* presenter.send({ _tag: "Hello" });
  yield* viewer.send({ _tag: "Hello" });

  const presenterHello = yield* presenter.next("PresenterView");
  const viewerHello = yield* viewer.next("ViewerView");

  yield* check(
    "hello views agree",
    presenterHello.view.revision === viewerHello.view.revision,
    `revision ${presenterHello.view.revision}`
  );

  const forged = yield* connect(url, `${session.viewerCredential}x`).pipe(
    Effect.flatMap((socket) => socket.send({ _tag: "Hello" })),
    Effect.andThen(Effect.sleep(Duration.seconds(1))),
    Effect.as("opened"),
    Effect.catchCause(() => Effect.succeed("refused"))
  );

  yield* check("forged credential refused", forged === "refused", forged);

  // A genuine credential for this session, offered to another live session.
  const otherSession = yield* startSession(yield* signIn);
  const otherUrl = url.replace(session.sessionId, otherSession.sessionId);

  const crossSession = yield* connect(otherUrl, session.viewerCredential).pipe(
    Effect.flatMap((socket) => socket.send({ _tag: "Hello" })),
    Effect.andThen(Effect.sleep(Duration.seconds(1))),
    Effect.as("opened"),
    Effect.catchCause(() => Effect.succeed("refused"))
  );

  yield* check(
    "another session's credential refused",
    crossSession === "refused",
    crossSession
  );

  const { question } = presenterHello.view;
  const [firstRegion] = question.regions;

  const tap = {
    _tag: "Tap",
    commandId: crypto.randomUUID(),
    point: firstRegion ? centerOf(firstRegion.rect) : { x: 0.5, y: 0.5 },
    questionId: question.id,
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
    commandId: crypto.randomUUID(),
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

  for (let index = 1; index <= timedTaps; index += 1) {
    yield* Effect.sleep(tapEvery);

    const timedTap = yield* timed(
      viewer
        .send({
          _tag: "Command",
          command: {
            ...tap,
            commandId: crypto.randomUUID(),
            questionId: current.view.question.id,
          },
        })
        .pipe(Effect.andThen(viewer.next("Accepted")))
    );

    yield* check(
      `timed tap ${index}/${timedTaps}`,
      true,
      `${timedTap.millis} ms`
    );
  }

  if (failures > 0) {
    return yield* Effect.die(new Error(`${failures} check(s) failed`));
  }
});

Effect.runPromise(
  program.pipe(
    Effect.scoped,
    Effect.provide(Socket.layerWebSocketConstructorGlobal)
  )
);

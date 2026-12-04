// The assessor web handler's `SubjectsRpc` procedures over real SQLite, called through the typed
// client over HTTP, with a fake session lookup keyed by cookie: auth,
// isolation, typed errors and wide events as clients and PostHog see them.
import { afterEach, describe, expect, test } from "bun:test";

import { AssessorRpc, assessorRpcPath } from "@repo/contracts/assessor-rpc";
import { StimulusUrls } from "@repo/contracts/stimulus-urls";
import { makeTestAttemptsServices } from "@repo/db/testing";
import type { SignedInUser } from "@repo/domain/auth";
import { Effect, ErrorReporter, Layer, Logger, Option, Redacted } from "effect";
import { FetchHttpClient } from "effect/http";
import { RpcClient, RpcSerialization } from "effect/rpc";
import type { RpcClientError, RpcGroup } from "effect/rpc";

import { makeAssessorRpcHandler } from "./assessor-rpc.server";
import { AuthSessionError } from "./auth-session-error";
import { AuthSessions } from "./auth-sessions";
import { SessionControl } from "./session-control";
import { SessionControlError } from "./session-control-error";

type AssessorRpcClient = RpcClient.RpcClient<
  RpcGroup.Rpcs<typeof AssessorRpc>,
  RpcClientError.RpcClientError
>;

const origin = "https://web.test";

// Session cookie → who it signs in.
const users = new Map<string, SignedInUser>([
  [
    "session=alice",
    {
      email: "alice@example.test",
      id: "user-alice",
      image: null,
      name: "Alice",
    },
  ],
  [
    "session=bob",
    { email: "bob@example.test", id: "user-bob", image: null, name: "Bob" },
  ],
]);

const disposers: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(
    disposers.splice(0).map(async (dispose) => {
      await dispose();
    })
  );
});

const makeHarness = (options?: {
  readonly authDown?: boolean;
  readonly sessionsDown?: boolean;
  readonly sessionEnded?: boolean;
}) => {
  const reported: string[] = [];
  // Each session start the Session Worker was asked for.
  const sessionStarts: { sessionId: string; attemptId: string }[] = [];
  // Each session a viewer invitation was asked for.
  const invites: string[] = [];
  const logged: ReturnType<typeof Logger.formatStructured.log>[] = [];
  // The URL each session lookup was asked for, to check the public origin.
  const lookups: string[] = [];

  const FakeSessions = Layer.succeed(AuthSessions, {
    currentUser: (request) =>
      Effect.gen(function* lookUp() {
        lookups.push(request.url);

        if (options?.authDown === true) {
          return yield* new AuthSessionError({ cause: new Error("down") });
        }

        return users.get(request.headers.get("cookie") ?? "") ?? null;
      }),
  });

  const FakeSessionControl = Layer.succeed(SessionControl, {
    start: (sessionId, { attemptId }) =>
      Effect.gen(function* startSession() {
        sessionStarts.push({ attemptId, sessionId });

        if (options?.sessionsDown === true) {
          return yield* new SessionControlError({ cause: new Error("down") });
        }

        return {
          expiresAt: 1,
          presenterCredential: `presenter-${sessionId}`,
        };
      }),
    invite: (sessionId) =>
      Effect.sync(() => {
        invites.push(sessionId);

        return options?.sessionEnded === true
          ? Option.none()
          : Option.some({
              expiresAt: 1,
              invitation: `invitation-${sessionId}`,
            });
      }),
  });

  const { dispose, handler } = makeAssessorRpcHandler(
    Layer.mergeAll(
      makeTestAttemptsServices(),
      FakeSessionControl,
      StimulusUrls.layer(Redacted.make("test-secret")),
      FakeSessions,
      ErrorReporter.layer([
        ErrorReporter.make(({ error }) => {
          reported.push(`${error.name}: ${error.message}`);
        }),
      ]),
      Logger.layer([
        Logger.make((logOptions) => {
          logged.push(Logger.formatStructured.log(logOptions));
        }),
      ])
    )
  );

  disposers.push(dispose);

  // Requests as a browser page sends them: with cookies.
  const runAs = async <A, E>(
    cookie: string | null,
    program: (client: AssessorRpcClient) => Effect.Effect<A, E>
  ) => {
    const fetchFromHandler: typeof fetch = Object.assign(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const headers = new Headers(init?.headers);

        if (cookie !== null) {
          headers.set("cookie", cookie);
        }

        return await handler(new Request(input, { ...init, headers }));
      },
      { preconnect: fetch.preconnect }
    );

    const ClientTransport = RpcClient.layerProtocolHttp({
      url: `${origin}${assessorRpcPath}`,
    }).pipe(Layer.provide([RpcSerialization.layerJson, FetchHttpClient.layer]));

    return await Effect.runPromise(
      Effect.scoped(
        Effect.flatMap(RpcClient.make(AssessorRpc), program).pipe(
          Effect.provide(ClientTransport),
          Effect.provideService(FetchHttpClient.Fetch, fetchFromHandler)
        )
      )
    );
  };

  return { invites, logged, lookups, reported, runAs, sessionStarts };
};

describe("SubjectsRpc handler", () => {
  test("a signed-out call is rejected with UnauthorizedError and one Info event", async () => {
    const { logged, reported, runAs } = makeHarness();

    const failure = await runAs(null, (client) =>
      client.listSubjects({}).pipe(Effect.flip)
    );

    expect(failure).toMatchObject({ _tag: "UnauthorizedError" });
    expect(reported).toEqual([]);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      annotations: {
        "auth.signed_in": false,
        "error.type": "UnauthorizedError",
        outcome: "failure",
        "rpc.method": "listSubjects",
      },
      level: "INFO",
      message: "assessor.rpc",
    });
  });

  test("an unknown session cookie is rejected too", async () => {
    const { runAs } = makeHarness();

    const failure = await runAs("session=forged", (client) =>
      client.createSubject({ displayName: "Sam" }).pipe(Effect.flip)
    );

    expect(failure).toMatchObject({ _tag: "UnauthorizedError" });
  });

  test("the session lookup gets the call's own request (public URL, cookies)", async () => {
    const { lookups, runAs } = makeHarness();

    await runAs("session=alice", (client) => client.listSubjects({}));

    expect(lookups).toEqual([`${origin}${assessorRpcPath}/`]);
  });

  test("auth down → AuthUnavailableError to the client, the cause reported once", async () => {
    const { logged, reported, runAs } = makeHarness({ authDown: true });

    const failure = await runAs("session=alice", (client) =>
      client.listSubjects({}).pipe(Effect.flip)
    );

    expect(failure).toMatchObject({ _tag: "AuthUnavailableError" });
    expect(failure).not.toHaveProperty("cause");
    expect(reported.map((entry) => entry.split(":")[0])).toEqual([
      "AuthSessionError",
    ]);
    expect(logged[0]).toMatchObject({ level: "ERROR" });
  });

  test("another assessor's subject is not found, and lists stay separate", async () => {
    const { runAs } = makeHarness();

    const created = await runAs("session=alice", (client) =>
      client.createSubject({ displayName: "Sam", reference: "C-12" })
    );

    const [missing, bobsList] = await runAs("session=bob", (client) =>
      Effect.all(
        [
          client.getSubject({ id: created.id }).pipe(Effect.flip),
          client.listSubjects({ q: "Sam" }),
        ],
        { concurrency: 1 }
      )
    );

    expect(missing).toMatchObject({
      _tag: "SubjectNotFoundError",
      id: created.id,
    });
    expect(bobsList).toEqual([]);

    const alicesList = await runAs("session=alice", (client) =>
      client.listSubjects({ q: "sam" })
    );

    expect(alicesList.map(({ id }) => id)).toEqual([created.id]);
  });

  test("archive hides from the default list until restored", async () => {
    const { runAs } = makeHarness();

    const result = await runAs("session=alice", (client) =>
      Effect.gen(function* archiveFlow() {
        const { id } = yield* client.createSubject({ displayName: "Sam" });

        yield* client.archiveSubject({ id });

        const hidden = yield* client.listSubjects({});
        const all = yield* client.listSubjects({ includeArchived: true });

        yield* client.restoreSubject({ id });

        return { all, hidden, visible: yield* client.listSubjects({}) };
      })
    );

    expect(result.hidden).toEqual([]);
    expect(result.all).toHaveLength(1);
    expect(result.visible).toHaveLength(1);
  });

  test("blank names are rejected by the contract before sending", async () => {
    const { logged, runAs } = makeHarness();

    // oxlint-disable-next-line typescript/await-thenable, typescript/no-confusing-void-expression -- bun-types types `rejects` matchers as sync; they return a promise to await
    await expect(
      runAs("session=alice", (client) =>
        client.createSubject({ displayName: "   " })
      )
    ).rejects.toThrow("Schema validation failed");
    expect(logged).toEqual([]);
  });

  test("one wide event per call, with ids and counts but no personal data", async () => {
    const { logged, runAs } = makeHarness();

    await runAs("session=alice", (client) =>
      Effect.gen(function* calls() {
        const { id } = yield* client.createSubject({
          displayName: "Samantha Private",
          reference: "CASE-SECRET",
        });

        yield* client.listSubjects({ q: "Samantha" });
        yield* client.getSubject({ id });
      })
    );

    expect(logged.map(({ message }) => message)).toEqual([
      "assessor.rpc",
      "assessor.rpc",
      "assessor.rpc",
    ]);
    expect(logged[0]?.annotations).toMatchObject({
      "rpc.method": "createSubject",
      "subject.archived": false,
      "user.id": "user-alice",
    });
    expect(logged[1]?.annotations).toMatchObject({
      "search.has_query": true,
      "subjects.count": 1,
    });

    const wire = JSON.stringify(logged);

    for (const personal of ["Samantha", "CASE-SECRET", "alice@example.test"]) {
      expect(wire).not.toContain(personal);
    }
  });
});

describe("LibraryRpc handler", () => {
  const sample = { definitionId: "everyday-objects", version: 1 };

  test("signed out, the library is closed", async () => {
    const { runAs } = makeHarness();

    const failures = await runAs(null, (client) =>
      Effect.all(
        [
          client.listAssessments().pipe(Effect.flip),
          client.getAssessment(sample).pipe(Effect.flip),
        ],
        { concurrency: 1 }
      )
    );

    expect(failures.map(({ _tag }) => _tag)).toEqual([
      "UnauthorizedError",
      "UnauthorizedError",
    ]);
  });

  test("any assessor reads the seeded library, with a signed URL per stimulus", async () => {
    const { runAs } = makeHarness();

    const [summaries, result] = await runAs("session=bob", (client) =>
      Effect.all([client.listAssessments(), client.getAssessment(sample)], {
        concurrency: 1,
      })
    );

    expect(summaries.map(({ id }) => id)).toEqual(["everyday-objects"]);

    const { assessment, stimuli } = result;
    const assetIds = assessment.assets.map(({ id }) => id).toSorted();

    expect(assessment.definition.questions).toHaveLength(6);
    expect(Object.keys(stimuli.urls).toSorted()).toEqual(assetIds);

    for (const [assetId, url] of Object.entries(stimuli.urls)) {
      expect(url).toStartWith(
        `/api/stimuli/${assetId}?exp=${stimuli.expiresAt}&sig=`
      );
    }
  });

  test("an unknown version is an expected NotFound, at Info", async () => {
    const { logged, reported, runAs } = makeHarness();

    const failure = await runAs("session=alice", (client) =>
      client.getAssessment({ ...sample, version: 99 }).pipe(Effect.flip)
    );

    expect(failure).toMatchObject({
      _tag: "AssessmentNotFoundError",
      definitionId: "everyday-objects",
      version: 99,
    });
    expect(reported).toEqual([]);
    expect(logged[0]).toMatchObject({
      annotations: {
        "assessment.definition_id": "everyday-objects",
        "assessment.version": 99,
        "rpc.method": "getAssessment",
      },
      level: "INFO",
    });
  });

  test("the wide event counts URLs but never carries one", async () => {
    const { logged, runAs } = makeHarness();

    await runAs("session=alice", (client) => client.getAssessment(sample));

    expect(logged[0]?.annotations).toMatchObject({
      "stimulus.urls_issued": 6,
      "user.id": "user-alice",
    });
    expect(JSON.stringify(logged)).not.toContain("sig=");
  });
});

describe("AttemptsRpc handler", () => {
  const pinned = { definitionId: "everyday-objects", definitionVersion: 1 };

  // One of Alice's subjects with one attempt on it.
  const aliceWithAttempt = async (
    runAs: ReturnType<typeof makeHarness>["runAs"]
  ) =>
    await runAs("session=alice", (client) =>
      Effect.gen(function* createSubjectAndAttempt() {
        const subject = yield* client.createSubject({ displayName: "Sam" });

        const attempt = yield* client.createAttempt({
          ...pinned,
          subjectId: subject.id,
        });

        return { attempt, subject };
      })
    );

  test("an assessor pins a subject and a version, and lists it", async () => {
    const { runAs } = makeHarness();
    const { attempt, subject } = await aliceWithAttempt(runAs);

    expect(attempt).toMatchObject({
      ...pinned,
      status: "created",
      subjectId: subject.id,
    });

    const listed = await runAs("session=alice", (client) =>
      client.listAttempts({ subjectId: subject.id })
    );

    expect(listed).toEqual([attempt]);
  });

  test("another assessor's attempt and subject are not found", async () => {
    const { runAs } = makeHarness();
    const { attempt, subject } = await aliceWithAttempt(runAs);

    const results = await runAs("session=bob", (client) =>
      Effect.gen(function* crossOwner() {
        const errors = yield* Effect.all(
          [
            client.getAttempt({ id: attempt.id }).pipe(Effect.flip),
            client.cancelAttempt({ id: attempt.id }).pipe(Effect.flip),
            client.getAttemptAssessment({ id: attempt.id }).pipe(Effect.flip),
            client
              .createAttempt({ ...pinned, subjectId: subject.id })
              .pipe(Effect.flip),
          ],
          { concurrency: 1 }
        );

        return {
          errors: errors.map(({ _tag }) => _tag),
          list: yield* client.listAttempts({ subjectId: subject.id }),
        };
      })
    );

    expect(results).toEqual({
      errors: [
        "AttemptNotFoundError",
        "AttemptNotFoundError",
        "AttemptNotFoundError",
        "SubjectNotFoundError",
      ],
      list: [],
    });
  });

  test("an archived subject must be restored before a new attempt", async () => {
    const { reported, runAs } = makeHarness();

    const outcome = await runAs("session=alice", (client) =>
      Effect.gen(function* archiveThenRestore() {
        const subject = yield* client.createSubject({ displayName: "Sam" });
        const input = { ...pinned, subjectId: subject.id };

        yield* client.archiveSubject({ id: subject.id });
        const refused = yield* client.createAttempt(input).pipe(Effect.flip);

        yield* client.restoreSubject({ id: subject.id });
        const created = yield* client.createAttempt(input);

        return { created: created.status, refused: refused._tag };
      })
    );

    expect(outcome).toEqual({
      created: "created",
      refused: "SubjectArchivedError",
    });
    expect(reported).toEqual([]);
  });

  test("an unknown version can't be pinned", async () => {
    const { runAs } = makeHarness();

    const failure = await runAs("session=alice", (client) =>
      Effect.gen(function* pinMissingVersion() {
        const subject = yield* client.createSubject({ displayName: "Sam" });

        return yield* client
          .createAttempt({
            ...pinned,
            definitionVersion: 9,
            subjectId: subject.id,
          })
          .pipe(Effect.flip);
      })
    );

    expect(failure).toMatchObject({
      _tag: "AssessmentNotFoundError",
      version: 9,
    });
  });

  test("cancel discards once; a second cancel is rejected with the status", async () => {
    const { logged, reported, runAs } = makeHarness();
    const { attempt } = await aliceWithAttempt(runAs);

    const [cancelled, again] = await runAs("session=alice", (client) =>
      Effect.all(
        [
          client.cancelAttempt({ id: attempt.id }),
          client.cancelAttempt({ id: attempt.id }).pipe(Effect.flip),
        ],
        { concurrency: 1 }
      )
    );

    expect(cancelled.status).toBe("discarded");
    expect(again).toMatchObject({
      _tag: "AttemptTransitionRejectedError",
      status: "discarded",
      to: "discarded",
    });
    expect(reported).toEqual([]);
    expect(logged.at(-1)).toMatchObject({
      annotations: {
        "attempt.id": attempt.id,
        "error.type": "AttemptTransitionRejectedError",
      },
      level: "INFO",
    });
  });

  test("the owner gets the pinned version with signed stimulus URLs", async () => {
    const { logged, runAs } = makeHarness();
    const { attempt } = await aliceWithAttempt(runAs);

    const { assessment, stimuli } = await runAs("session=alice", (client) =>
      client.getAttemptAssessment({ id: attempt.id })
    );

    expect(assessment.definition).toMatchObject({
      id: "everyday-objects",
      version: 1,
    });
    expect(Object.keys(stimuli.urls)).toHaveLength(assessment.assets.length);
    expect(logged.at(-1)?.annotations).toMatchObject({
      "attempt.id": attempt.id,
      "rpc.method": "getAttemptAssessment",
      "stimulus.urls_issued": assessment.assets.length,
    });
    expect(JSON.stringify(logged)).not.toContain("sig=");
  });
  test("starting a session takes the attempt live; again re-enters it", async () => {
    const { logged, runAs, sessionStarts } = makeHarness();
    const { attempt } = await aliceWithAttempt(runAs);

    const [first, again, live] = await runAs("session=alice", (client) =>
      Effect.all(
        [
          client.startAttemptSession({ id: attempt.id }),
          client.startAttemptSession({ id: attempt.id }),
          client.getAttempt({ id: attempt.id }),
        ],
        { concurrency: 1 }
      )
    );

    expect(first.presenterCredential).toBe(`presenter-${first.sessionId}`);
    expect(again.sessionId).toBe(first.sessionId);
    expect(live).toMatchObject({ sessionId: first.sessionId, status: "live" });
    expect(sessionStarts).toEqual([
      { attemptId: attempt.id, sessionId: first.sessionId },
      { attemptId: attempt.id, sessionId: first.sessionId },
    ]);
    // Ids only: a credential never reaches a log line.
    expect(JSON.stringify(logged)).not.toContain("presenter-");
  });

  test("an ended or foreign attempt gets no session", async () => {
    const { runAs, sessionStarts } = makeHarness();
    const { attempt } = await aliceWithAttempt(runAs);

    await runAs("session=alice", (client) =>
      client.cancelAttempt({ id: attempt.id })
    );

    const ended = await runAs("session=alice", (client) =>
      client.startAttemptSession({ id: attempt.id }).pipe(Effect.flip)
    );

    const foreign = await runAs("session=bob", (client) =>
      client.startAttemptSession({ id: attempt.id }).pipe(Effect.flip)
    );

    expect(ended).toMatchObject({ _tag: "AttemptTransitionRejectedError" });
    expect(foreign).toMatchObject({ _tag: "AttemptNotFoundError" });
    expect(sessionStarts).toEqual([]);
  });

  test("a Session Worker failure is unavailable and reported; a retry re-enters", async () => {
    const down = makeHarness({ sessionsDown: true });
    const { attempt } = await aliceWithAttempt(down.runAs);

    const failure = await down.runAs("session=alice", (client) =>
      client.startAttemptSession({ id: attempt.id }).pipe(Effect.flip)
    );

    const live = await down.runAs("session=alice", (client) =>
      client.getAttempt({ id: attempt.id })
    );

    expect(failure).toMatchObject({ _tag: "AttemptsUnavailableError" });
    expect(down.reported).toEqual([
      "SessionControlError: Session control call failed",
    ]);
    // D1 went first, so the retry finds the same session.
    expect(live.status).toBe("live");
    expect(down.sessionStarts).toEqual([
      { attemptId: attempt.id, sessionId: live.sessionId ?? "" },
    ]);
  });

  test("a live attempt's assessor gets a viewer invitation; it never reaches a log line", async () => {
    const { invites, logged, runAs } = makeHarness();
    const { attempt } = await aliceWithAttempt(runAs);

    const [{ sessionId }, invited] = await runAs("session=alice", (client) =>
      Effect.all(
        [
          client.startAttemptSession({ id: attempt.id }),
          client.inviteAttemptViewer({ id: attempt.id }),
        ],
        { concurrency: 1 }
      )
    );

    expect(invited).toEqual({
      expiresAt: 1,
      invitation: `invitation-${sessionId}`,
    });
    expect(invites).toEqual([sessionId]);
    expect(logged.at(-1)?.annotations).toMatchObject({
      "attempt.id": attempt.id,
      "rpc.method": "inviteAttemptViewer",
      "session.id": sessionId,
    });
    expect(JSON.stringify(logged)).not.toContain("invitation-");
  });

  test("no invitation for an attempt that isn't live, another assessor's, or an ended session", async () => {
    const harness = makeHarness();
    const { attempt } = await aliceWithAttempt(harness.runAs);

    const [notStarted, foreign] = await Promise.all([
      harness.runAs("session=alice", (client) =>
        client.inviteAttemptViewer({ id: attempt.id }).pipe(Effect.flip)
      ),
      harness.runAs("session=bob", (client) =>
        client.inviteAttemptViewer({ id: attempt.id }).pipe(Effect.flip)
      ),
    ]);

    const ended = makeHarness({ sessionEnded: true });
    const { attempt: endedAttempt } = await aliceWithAttempt(ended.runAs);

    const afterEnd = await ended.runAs("session=alice", (client) =>
      client
        .startAttemptSession({ id: endedAttempt.id })
        .pipe(
          Effect.andThen(client.inviteAttemptViewer({ id: endedAttempt.id })),
          Effect.flip
        )
    );

    expect(notStarted).toMatchObject({
      _tag: "AttemptNotLiveError",
      status: "created",
    });
    expect(foreign).toMatchObject({ _tag: "AttemptNotFoundError" });
    expect(harness.invites).toEqual([]);
    expect(afterEnd).toMatchObject({
      _tag: "AttemptNotLiveError",
      status: "live",
    });
    expect([...harness.reported, ...ended.reported]).toEqual([]);
  });
});

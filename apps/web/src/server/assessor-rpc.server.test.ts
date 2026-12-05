// The assessor web handler's `SubjectsRpc` procedures over real SQLite, called through the typed
// client over HTTP, with a fake session lookup keyed by cookie: auth,
// isolation, typed errors and wide events as clients and PostHog see them.
import { afterEach, describe, expect, it } from "@effect/vitest";
import { AssessorRpc, assessorRpcPath } from "@repo/contracts/assessor-rpc";
import { StimulusUrls } from "@repo/contracts/stimulus-urls";
import { AttemptResultsRepo } from "@repo/db";
import { makeTestAttemptsServices } from "@repo/db/testing";
import type { AttemptResults } from "@repo/domain/attempt-results";
import { OwnerIdSchema } from "@repo/domain/auth";
import type { SignedInUser } from "@repo/domain/auth";
import { env } from "cloudflare:workers";
import {
  Cause,
  Effect,
  ErrorReporter,
  Exit,
  Layer,
  Logger,
  Option,
  Redacted,
  Schema,
} from "effect";
import { FetchHttpClient } from "effect/http";
import { RpcClient, RpcSerialization } from "effect/rpc";
import type { RpcClientError, RpcGroup } from "effect/rpc";

import { makeAssessorRpcHandler } from "./assessor-rpc.server";
import { AuthSessionError } from "./auth-session-error";
import { AuthSessions } from "./auth-sessions";
import { SessionControl } from "./session-control";
import { SessionControlError } from "./session-control-error";

// For "never in a log line" checks over the whole record list.
const encodeJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));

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
      id: OwnerIdSchema.make("user-alice"),
      image: null,
      name: "Alice",
    },
  ],
  [
    "session=bob",
    {
      email: "bob@example.test",
      id: OwnerIdSchema.make("user-bob"),
      image: null,
      name: "Bob",
    },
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
      makeTestAttemptsServices(env.DB),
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
  const runAs = <A, E>(
    cookie: string | null,
    program: (client: AssessorRpcClient) => Effect.Effect<A, E>
  ) => {
    const fetchFromHandler: typeof fetch = async (
      input: RequestInfo | URL,
      init?: RequestInit
    ) => {
      const headers = new Headers(init?.headers);

      if (cookie !== null) {
        headers.set("cookie", cookie);
      }

      return await handler(new Request(input, { ...init, headers }));
    };

    const ClientTransport = RpcClient.layerProtocolHttp({
      url: `${origin}${assessorRpcPath}`,
    }).pipe(Layer.provide([RpcSerialization.layerJson, FetchHttpClient.layer]));

    return Effect.scoped(
      Effect.flatMap(RpcClient.make(AssessorRpc), program).pipe(
        Effect.provide(ClientTransport),
        Effect.provideService(FetchHttpClient.Fetch, fetchFromHandler)
      )
    );
  };

  return { invites, logged, lookups, reported, runAs, sessionStarts };
};

describe("SubjectsRpc handler", () => {
  it.effect(
    "a signed-out call is rejected with UnauthorizedError and one Info event",
    () =>
      Effect.gen(function* test() {
        const { logged, reported, runAs } = makeHarness();

        const failure = yield* runAs(null, (client) =>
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
      })
  );

  it.effect("an unknown session cookie is rejected too", () =>
    Effect.gen(function* test() {
      const { runAs } = makeHarness();

      const failure = yield* runAs("session=forged", (client) =>
        client.createSubject({ displayName: "Sam" }).pipe(Effect.flip)
      );

      expect(failure).toMatchObject({ _tag: "UnauthorizedError" });
    })
  );

  it.effect(
    "the session lookup gets the call's own request (public URL, cookies)",
    () =>
      Effect.gen(function* test() {
        const { lookups, runAs } = makeHarness();

        yield* runAs("session=alice", (client) => client.listSubjects({}));

        expect(lookups).toEqual([`${origin}${assessorRpcPath}/`]);
      })
  );

  it.effect(
    "auth down → AuthUnavailableError to the client, the cause reported once",
    () =>
      Effect.gen(function* test() {
        const { logged, reported, runAs } = makeHarness({ authDown: true });

        const failure = yield* runAs("session=alice", (client) =>
          client.listSubjects({}).pipe(Effect.flip)
        );

        expect(failure).toMatchObject({ _tag: "AuthUnavailableError" });
        expect(failure).not.toHaveProperty("cause");
        expect(reported.map((entry) => entry.split(":")[0])).toEqual([
          "AuthSessionError",
        ]);
        expect(logged[0]).toMatchObject({ level: "ERROR" });
      })
  );

  it.effect(
    "another assessor's subject is not found, and lists stay separate",
    () =>
      Effect.gen(function* test() {
        const { runAs } = makeHarness();

        const created = yield* runAs("session=alice", (client) =>
          client.createSubject({ displayName: "Sam", reference: "C-12" })
        );

        const [missing, bobsList] = yield* runAs("session=bob", (client) =>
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

        const alicesList = yield* runAs("session=alice", (client) =>
          client.listSubjects({ q: "sam" })
        );

        expect(alicesList.map(({ id }) => id)).toEqual([created.id]);
      })
  );

  it.effect("archive hides from the default list until restored", () =>
    Effect.gen(function* test() {
      const { runAs } = makeHarness();

      const result = yield* runAs("session=alice", (client) =>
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
    })
  );

  it.effect("blank names are rejected by the contract before sending", () =>
    Effect.gen(function* test() {
      const { logged, runAs } = makeHarness();

      const refused = yield* runAs("session=alice", (client) =>
        client.createSubject({ displayName: "   " })
      ).pipe(Effect.exit);

      expect(
        Exit.isFailure(refused) ? Cause.pretty(refused.cause) : "sent"
      ).toContain("Schema validation failed");
      expect(logged).toEqual([]);
    })
  );

  it.effect(
    "one wide event per call, with ids and counts but no personal data",
    () =>
      Effect.gen(function* test() {
        const { logged, runAs } = makeHarness();

        yield* runAs("session=alice", (client) =>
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

        const wire = encodeJson(logged);

        for (const personal of [
          "Samantha",
          "CASE-SECRET",
          "alice@example.test",
        ]) {
          expect(wire).not.toContain(personal);
        }
      })
  );
});

describe("LibraryRpc handler", () => {
  const sample = { definitionId: "everyday-objects", version: 1 };

  it.effect("signed out, the library is closed", () =>
    Effect.gen(function* test() {
      const { runAs } = makeHarness();

      const failures = yield* runAs(null, (client) =>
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
    })
  );

  it.effect(
    "any assessor reads the seeded library, with a signed URL per stimulus",
    () =>
      Effect.gen(function* test() {
        const { runAs } = makeHarness();

        const [summaries, result] = yield* runAs("session=bob", (client) =>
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
          expect(
            url.startsWith(
              `/api/stimuli/${assetId}?exp=${stimuli.expiresAt}&sig=`
            )
          ).toBe(true);
        }
      })
  );

  it.effect("an unknown version is an expected NotFound, at Info", () =>
    Effect.gen(function* test() {
      const { logged, reported, runAs } = makeHarness();

      const failure = yield* runAs("session=alice", (client) =>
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
    })
  );

  it.effect("the wide event counts URLs but never carries one", () =>
    Effect.gen(function* test() {
      const { logged, runAs } = makeHarness();

      yield* runAs("session=alice", (client) => client.getAssessment(sample));

      expect(logged[0]?.annotations).toMatchObject({
        "stimulus.urls_issued": 6,
        "user.id": "user-alice",
      });
      expect(encodeJson(logged)).not.toContain("sig=");
    })
  );
});

describe("AttemptsRpc handler", () => {
  const pinned = { definitionId: "everyday-objects", definitionVersion: 1 };

  // One of Alice's subjects with one attempt on it.
  const aliceWithAttempt = (runAs: ReturnType<typeof makeHarness>["runAs"]) =>
    runAs("session=alice", (client) =>
      Effect.gen(function* createSubjectAndAttempt() {
        const subject = yield* client.createSubject({ displayName: "Sam" });

        const attempt = yield* client.createAttempt({
          ...pinned,
          subjectId: subject.id,
        });

        return { attempt, subject };
      })
    );

  it.effect("an assessor pins a subject and a version, and lists it", () =>
    Effect.gen(function* test() {
      const { runAs } = makeHarness();
      const { attempt, subject } = yield* aliceWithAttempt(runAs);

      expect(attempt).toMatchObject({
        ...pinned,
        status: "created",
        subjectId: subject.id,
      });

      const listed = yield* runAs("session=alice", (client) =>
        client.listAttempts({ subjectId: subject.id })
      );

      expect(listed).toEqual([attempt]);
    })
  );

  it.effect("another assessor's attempt and subject are not found", () =>
    Effect.gen(function* test() {
      const { runAs } = makeHarness();
      const { attempt, subject } = yield* aliceWithAttempt(runAs);

      const results = yield* runAs("session=bob", (client) =>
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
    })
  );

  it.effect("an archived subject must be restored before a new attempt", () =>
    Effect.gen(function* test() {
      const { reported, runAs } = makeHarness();

      const outcome = yield* runAs("session=alice", (client) =>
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
    })
  );

  it.effect("an unknown version can't be pinned", () =>
    Effect.gen(function* test() {
      const { runAs } = makeHarness();

      const failure = yield* runAs("session=alice", (client) =>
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
    })
  );

  it.effect(
    "cancel discards once; a second cancel is rejected with the status",
    () =>
      Effect.gen(function* test() {
        const { logged, reported, runAs } = makeHarness();
        const { attempt } = yield* aliceWithAttempt(runAs);

        const [cancelled, again] = yield* runAs("session=alice", (client) =>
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
      })
  );

  it.effect("the owner gets the pinned version with signed stimulus URLs", () =>
    Effect.gen(function* test() {
      const { logged, runAs } = makeHarness();
      const { attempt } = yield* aliceWithAttempt(runAs);

      const { assessment, stimuli } = yield* runAs("session=alice", (client) =>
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
      expect(encodeJson(logged)).not.toContain("sig=");
    })
  );
  it.effect(
    "starting a session takes the attempt live; again re-enters it",
    () =>
      Effect.gen(function* test() {
        const { logged, runAs, sessionStarts } = makeHarness();
        const { attempt } = yield* aliceWithAttempt(runAs);

        const [first, again, live] = yield* runAs("session=alice", (client) =>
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
        expect(live).toMatchObject({
          sessionId: first.sessionId,
          status: "live",
        });
        expect(sessionStarts).toEqual([
          { attemptId: attempt.id, sessionId: first.sessionId },
          { attemptId: attempt.id, sessionId: first.sessionId },
        ]);
        // Ids only: a credential never reaches a log line.
        expect(encodeJson(logged)).not.toContain("presenter-");
      })
  );

  it.effect("an ended or foreign attempt gets no session", () =>
    Effect.gen(function* test() {
      const { runAs, sessionStarts } = makeHarness();
      const { attempt } = yield* aliceWithAttempt(runAs);

      yield* runAs("session=alice", (client) =>
        client.cancelAttempt({ id: attempt.id })
      );

      const ended = yield* runAs("session=alice", (client) =>
        client.startAttemptSession({ id: attempt.id }).pipe(Effect.flip)
      );

      const foreign = yield* runAs("session=bob", (client) =>
        client.startAttemptSession({ id: attempt.id }).pipe(Effect.flip)
      );

      expect(ended).toMatchObject({ _tag: "AttemptTransitionRejectedError" });
      expect(foreign).toMatchObject({ _tag: "AttemptNotFoundError" });
      expect(sessionStarts).toEqual([]);
    })
  );

  it.effect(
    "a Session Worker failure is unavailable and reported; a retry re-enters",
    () =>
      Effect.gen(function* test() {
        const down = makeHarness({ sessionsDown: true });
        const { attempt } = yield* aliceWithAttempt(down.runAs);

        const failure = yield* down.runAs("session=alice", (client) =>
          client.startAttemptSession({ id: attempt.id }).pipe(Effect.flip)
        );

        const live = yield* down.runAs("session=alice", (client) =>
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
      })
  );

  it.effect(
    "a live attempt's assessor gets a viewer invitation; it never reaches a log line",
    () =>
      Effect.gen(function* test() {
        const { invites, logged, runAs } = makeHarness();
        const { attempt } = yield* aliceWithAttempt(runAs);

        const [{ sessionId }, invited] = yield* runAs(
          "session=alice",
          (client) =>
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
        expect(encodeJson(logged)).not.toContain("invitation-");
      })
  );

  it.effect(
    "no invitation for an attempt that isn't live, another assessor's, or an ended session",
    () =>
      Effect.gen(function* test() {
        const harness = makeHarness();
        const { attempt } = yield* aliceWithAttempt(harness.runAs);

        const [notStarted, foreign] = yield* Effect.all(
          [
            harness.runAs("session=alice", (client) =>
              client.inviteAttemptViewer({ id: attempt.id }).pipe(Effect.flip)
            ),
            harness.runAs("session=bob", (client) =>
              client.inviteAttemptViewer({ id: attempt.id }).pipe(Effect.flip)
            ),
          ],
          { concurrency: "unbounded" }
        );

        const ended = makeHarness({ sessionEnded: true });
        const { attempt: endedAttempt } = yield* aliceWithAttempt(ended.runAs);

        const afterEnd = yield* ended.runAs("session=alice", (client) =>
          client
            .startAttemptSession({ id: endedAttempt.id })
            .pipe(
              Effect.andThen(
                client.inviteAttemptViewer({ id: endedAttempt.id })
              ),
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
      })
  );

  describe("getAttemptResults", () => {
    const endedAt = Date.UTC(2026, 11, 4, 12, 30);

    const tapOf = (
      ordinal: number,
      questionId: string,
      regionId: string | null
    ) => ({
      at: endedAt - 60_000 + ordinal * 1000,
      by: ordinal % 2 === 0 ? ("presenter" as const) : ("viewer" as const),
      commandId: `tap-${ordinal}`,
      ordinal,
      point: { x: 0.25, y: 0.75 },
      questionId,
      regionId,
    });

    // Starts Alice's attempt, then ends it the way its session does (#40).
    const endedAttempt = (
      runAs: ReturnType<typeof makeHarness>["runAs"],
      outcome: AttemptResults["outcome"]
    ) =>
      Effect.gen(function* endAttempt() {
        const { attempt } = yield* aliceWithAttempt(runAs);

        const { sessionId } = yield* runAs("session=alice", (client) =>
          client.startAttemptSession({ id: attempt.id })
        );

        const kept = outcome !== "discarded";

        yield* Effect.gen(function* finalizeAttempt() {
          const repo = yield* AttemptResultsRepo;

          return yield* repo.finalize({
            answers: kept
              ? [
                  {
                    commandId: "tap-1",
                    correct: true,
                    questionId: "q1",
                    questionIndex: 0,
                    regionId: "q1-a",
                  },
                ]
              : [],
            attemptId: attempt.id,
            endedAt,
            outcome,
            sessionId,
            taps: kept ? [tapOf(0, "q1", "q1-b"), tapOf(1, "q1", "q1-a")] : [],
          });
        }).pipe(Effect.provide(makeTestAttemptsServices(env.DB)), Effect.orDie);

        return attempt;
      });

    // Fails if the handler returns the repo's rows without the status and
    // outcome, or if the contract's schema drops `replaced`.
    it.effect(
      "completed and incomplete attempts read back with answers and replaced taps",
      () =>
        Effect.gen(function* test() {
          const { logged, runAs } = makeHarness();
          const completed = yield* endedAttempt(runAs, "completed");
          const timedOut = yield* endedAttempt(runAs, "expired_incomplete");

          const [first, second] = yield* runAs("session=alice", (client) =>
            Effect.forEach(
              [completed, timedOut],
              ({ id }) => client.getAttemptResults({ id }),
              { concurrency: 1 }
            )
          );

          const answers = [
            {
              ...tapOf(1, "q1", "q1-a"),
              correct: true,
              questionIndex: 0,
              replaced: [tapOf(0, "q1", "q1-b")],
            },
          ];

          expect(first).toEqual({
            answers,
            outcome: "completed",
            status: "completed",
          });
          expect(second).toEqual({
            answers,
            outcome: "expired_incomplete",
            status: "incomplete",
          });
          expect(logged.at(-1)?.annotations).toMatchObject({
            "attempt.answers_count": 1,
            "attempt.status": "incomplete",
            "rpc.method": "getAttemptResults",
          });
          expect(encodeJson(logged)).not.toContain("q1-a");
        })
    );

    // Fails if a discarded attempt returns taps or answers.
    it.effect("a discarded attempt is its status alone", () =>
      Effect.gen(function* test() {
        const { runAs } = makeHarness();
        const attempt = yield* endedAttempt(runAs, "discarded");

        const result = yield* runAs("session=alice", (client) =>
          client.getAttemptResults({ id: attempt.id })
        );

        expect(result).toEqual({ status: "discarded" });
      })
    );

    // Fails if the handler reads the owner from anywhere but `CurrentUser`
    // (so a foreign attempt reads), or reports a foreign one differently.
    it.effect("only the owner can read an attempt's results", () =>
      Effect.gen(function* test() {
        const { reported, runAs } = makeHarness();
        const attempt = yield* endedAttempt(runAs, "completed");

        const [foreign, signedOut] = yield* Effect.all(
          [
            runAs("session=bob", (client) =>
              client.getAttemptResults({ id: attempt.id }).pipe(Effect.flip)
            ),
            runAs(null, (client) =>
              client.getAttemptResults({ id: attempt.id }).pipe(Effect.flip)
            ),
          ],
          { concurrency: 1 }
        );

        expect(foreign).toMatchObject({ _tag: "AttemptNotFoundError" });
        expect(signedOut).toMatchObject({ _tag: "UnauthorizedError" });
        expect(reported).toEqual([]);
      })
    );

    // Fails if a created, live or cancelled attempt reads as an empty result.
    it.effect("an attempt that hasn't ended is reported as such", () =>
      Effect.gen(function* test() {
        const { reported, runAs } = makeHarness();
        const { attempt: created } = yield* aliceWithAttempt(runAs);
        const { attempt: live } = yield* aliceWithAttempt(runAs);
        const { attempt: cancelled } = yield* aliceWithAttempt(runAs);

        const failures = yield* runAs("session=alice", (client) =>
          Effect.gen(function* readEach() {
            yield* client.startAttemptSession({ id: live.id });
            yield* client.cancelAttempt({ id: cancelled.id });

            return yield* Effect.forEach(
              [created, live, cancelled],
              ({ id }) => client.getAttemptResults({ id }).pipe(Effect.flip),
              { concurrency: 1 }
            );
          })
        );

        expect(failures).toMatchObject([
          { _tag: "AttemptNotEndedError", status: "created" },
          { _tag: "AttemptNotEndedError", status: "live" },
          { _tag: "AttemptNotEndedError", status: "discarded" },
        ]);
        expect(reported).toEqual([]);
      })
    );
  });
});

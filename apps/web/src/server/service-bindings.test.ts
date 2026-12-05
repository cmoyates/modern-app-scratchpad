// The live adapters over service bindings, against fake bindings: what each
// sends to its Worker and how it reads every kind of answer. Pins today's
// behaviour, including the Session Worker's 410 for an ended session, and
// bounds each call: past its timeout the fetch is aborted and the call fails
// with the adapter's own error.
import { describe, expect, it } from "@effect/vitest";
import type { AssessmentDefinition } from "@repo/domain/assessment-session";
import { Effect, Fiber, Layer, Option, Schema } from "effect";
import { OtlpExporter } from "effect/observability";
import { TestClock } from "effect/testing";

import { AuthSessions } from "./auth-sessions";
import {
  authLookupTimeout,
  makeAuthSessionsLayer,
} from "./auth-sessions.live.server";
import type { ServiceBinding } from "./service-binding.server";
import { SessionControl } from "./session-control";
import {
  makeSessionControlLayer,
  sessionControlTimeout,
} from "./session-control.live.server";
import { joinResponse } from "./session-join";
import { SyncNotifier } from "./sync-notifier";
import {
  makeSyncNotifierLayer,
  syncNotifyTimeout,
} from "./sync-notifier.live.server";

// A binding that records each request and answers with `answer`.
const fakeBinding = (
  answer: (request: Request) => Response | Promise<Response>
) => {
  const received: Request[] = [];

  const binding: ServiceBinding = {
    fetch: async (input, init) => {
      const request = new Request(input, init);
      received.push(request);

      return await answer(request);
    },
  };

  return { binding, received };
};

// A binding that never answers until its call is aborted, and records the
// abort signal it was given.
const hangingBinding = () => {
  const signals: AbortSignal[] = [];

  const binding: ServiceBinding = {
    fetch: async (_input, init) => {
      const pending = Promise.withResolvers<Response>();
      const signal = init?.signal;

      if (signal !== undefined && signal !== null) {
        signals.push(signal);
        signal.addEventListener("abort", () => {
          pending.reject(new Error("aborted"));
        });
      }

      return await pending.promise;
    },
  };

  return { binding, signals };
};

// A binding that never answers and ignores the abort: the call must still
// end at its timeout, so a Worker that never reads the signal can't hold the
// request.
const deafBinding: ServiceBinding = {
  fetch: async () => await Promise.withResolvers<Response>().promise,
};

const unreachable: ServiceBinding = {
  fetch: async () => await Promise.reject(new Error("binding down")),
};

const user = {
  email: "check@example.test",
  id: "user-1",
  image: null,
  name: "Check",
};

const pageRequest = (cookie?: string) =>
  new Request("https://web.test/subjects", {
    headers: cookie === undefined ? {} : { cookie },
  });

const currentUser = (binding: ServiceBinding, request: Request) =>
  Effect.gen(function* lookUp() {
    const sessions = yield* AuthSessions;

    return yield* sessions.currentUser(request);
  }).pipe(Effect.provide(makeAuthSessionsLayer(binding)));

describe("AuthSessions over the Auth binding", () => {
  it.effect("skips the hop when the request has no cookie", () =>
    Effect.gen(function* noCookie() {
      const auth = fakeBinding(() => Response.json({ user }));

      expect(yield* currentUser(auth.binding, pageRequest())).toBeNull();
      expect(auth.received).toHaveLength(0);
    })
  );

  it.effect("asks get-session on the request's origin, with its cookie", () =>
    Effect.gen(function* signedIn() {
      const auth = fakeBinding(() => Response.json({ user }));

      expect(yield* currentUser(auth.binding, pageRequest("s=1"))).toEqual(
        user
      );
      const [sent] = auth.received;
      expect(sent?.url).toBe("https://web.test/api/auth/get-session");
      expect(sent?.headers.get("cookie")).toBe("s=1");
    })
  );

  it.effect("sends the call's trace, so the Auth Worker's spans join it", () =>
    Effect.gen(function* traced() {
      const auth = fakeBinding(() => Response.json({ user }));

      yield* currentUser(auth.binding, pageRequest("s=1"));

      expect(auth.received[0]?.headers.get("traceparent")).toMatch(
        /^00-[\da-f]{32}-[\da-f]{16}-0[01]$/u
      );
    })
  );

  it.effect("reads a null session as signed out", () =>
    Effect.gen(function* signedOut() {
      const auth = fakeBinding(() => Response.json(null));

      expect(yield* currentUser(auth.binding, pageRequest("s=1"))).toBeNull();
    })
  );

  it.effect(
    "fails with AuthSessionError on a non-2xx, a bad body or no answer",
    () =>
      Effect.gen(function* failures() {
        const bindings = [
          fakeBinding(() => new Response("nope", { status: 500 })).binding,
          fakeBinding(() => new Response("not json")).binding,
          unreachable,
        ];

        for (const binding of bindings) {
          const error = yield* Effect.flip(
            currentUser(binding, pageRequest("s=1"))
          );

          expect(error._tag).toBe("AuthSessionError");
        }
      })
  );
});

const square = (x: number, y: number) => ({ height: 0.4, width: 0.4, x, y });

const definition: AssessmentDefinition = {
  id: "test-definition",
  options: { viewerFeedback: "selection" },
  questions: [
    {
      _tag: "ImageHotspot",
      correctRegionId: "q1-a",
      id: "q1",
      regions: [
        { id: "q1-a", rect: square(0.05, 0.05) },
        { id: "q1-b", rect: square(0.55, 0.55) },
      ],
      stimulus: { assetId: "asset-1" },
    },
  ],
  version: 1,
};

const withControl = <A, E>(
  binding: ServiceBinding,
  call: (control: SessionControl["Service"]) => Effect.Effect<A, E>
) =>
  Effect.gen(function* control() {
    return yield* call(yield* SessionControl);
  }).pipe(Effect.provide(makeSessionControlLayer(binding)));

const decodeJson = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Unknown)
);

const bodyOf = (message: Pick<Response, "text"> | undefined) =>
  Effect.promise(async () => (await message?.text()) ?? "");

describe("SessionControl over the Session binding", () => {
  it.effect("start posts the definition and decodes the credential", () =>
    Effect.gen(function* start() {
      const session = fakeBinding(() =>
        Response.json({ expiresAt: 100, presenterCredential: "presenter" })
      );

      const started = yield* withControl(session.binding, (control) =>
        control.start("session-1", { attemptId: "attempt-1", definition })
      );

      expect(started).toEqual({
        expiresAt: 100,
        presenterCredential: "presenter",
      });
      const [sent] = session.received;
      expect(sent?.method).toBe("POST");
      expect(sent?.url).toBe("https://session/sessions/session-1/start");
      expect(sent?.headers.get("content-type")).toBe("application/json");
      expect(yield* decodeJson(yield* bodyOf(sent))).toEqual({
        attemptId: "attempt-1",
        definition,
      });
    })
  );

  it.effect("invite reads 410 (session ended) as none", () =>
    Effect.gen(function* ended() {
      const session = fakeBinding(() => new Response(null, { status: 410 }));

      const invitation = yield* withControl(session.binding, (control) =>
        control.invite("session-1")
      );

      expect(invitation).toEqual(Option.none());
      expect(session.received[0]?.url).toBe(
        "https://session/sessions/session-1/invite"
      );
    })
  );

  it.effect("invite decodes a new invitation", () =>
    Effect.gen(function* invited() {
      const session = fakeBinding(() =>
        Response.json({ expiresAt: 200, invitation: "fragment-only" })
      );

      const invitation = yield* withControl(session.binding, (control) =>
        control.invite("session-1")
      );

      expect(invitation).toEqual(
        Option.some({ expiresAt: 200, invitation: "fragment-only" })
      );
    })
  );

  it.effect(
    "fails with SessionControlError on a non-2xx, a bad body or no answer",
    () =>
      Effect.gen(function* failures() {
        const bindings = [
          fakeBinding(() => new Response("nope", { status: 500 })).binding,
          fakeBinding(() => Response.json({ unexpected: true })).binding,
          unreachable,
        ];

        for (const binding of bindings) {
          const error = yield* Effect.flip(
            withControl(binding, (control) => control.invite("session-1"))
          );

          expect(error._tag).toBe("SessionControlError");
        }
      })
  );
});

const notify = (binding: ServiceBinding) =>
  Effect.gen(function* scheduleAndWait() {
    const scheduled: Promise<unknown>[] = [];

    const layer = makeSyncNotifierLayer(binding, (work) => {
      scheduled.push(work);
    }).pipe(Layer.provide(OtlpExporter.layerFlusher));

    yield* Effect.gen(function* notifyOnce() {
      const notifier = yield* SyncNotifier;

      yield* notifier.notify(7);
    }).pipe(Effect.provide(layer));

    expect(scheduled).toHaveLength(1);
    yield* Effect.promise(async () => await Promise.all(scheduled));
  });

describe("SyncNotifier over the Sync binding", () => {
  it.effect("posts the change log position after the response", () =>
    Effect.gen(function* posts() {
      const sync = fakeBinding(() => new Response(null, { status: 204 }));

      yield* notify(sync.binding);

      const [sent] = sync.received;
      expect(sent?.url).toBe("https://sync/notify");
      expect(sent?.method).toBe("POST");
      expect(yield* bodyOf(sent)).toBe('{"upTo":7}');
    })
  );

  it.effect("drops a failure: the write is already committed", () =>
    Effect.gen(function* swallows() {
      yield* notify(unreachable);
      yield* notify(
        fakeBinding(() => new Response("nope", { status: 500 })).binding
      );
    })
  );
});

describe("binding call timeouts", () => {
  it.effect(
    "an Auth lookup past its timeout is aborted, as AuthSessionError",
    () =>
      Effect.gen(function* authTimeout() {
        const auth = hangingBinding();

        const lookup = yield* Effect.forkChild(
          Effect.flip(currentUser(auth.binding, pageRequest("s=1")))
        );

        yield* TestClock.adjust(authLookupTimeout);
        const error = yield* Fiber.join(lookup);

        expect(error._tag).toBe("AuthSessionError");
        expect(auth.signals[0]?.aborted).toBe(true);
      })
  );

  it.effect(
    "a session control call past its timeout is aborted, as SessionControlError",
    () =>
      Effect.gen(function* controlTimeout() {
        const session = hangingBinding();

        const call = yield* Effect.forkChild(
          Effect.flip(
            withControl(session.binding, (control) =>
              control.invite("session-1")
            )
          )
        );

        yield* TestClock.adjust(sessionControlTimeout);
        const error = yield* Fiber.join(call);

        expect(error._tag).toBe("SessionControlError");
        expect(session.signals[0]?.aborted).toBe(true);
      })
  );

  it.effect(
    "a call still ends at its timeout when the binding ignores the abort",
    () =>
      Effect.gen(function* ignoresAbort() {
        const lookup = yield* Effect.forkChild(
          Effect.flip(currentUser(deafBinding, pageRequest("s=1")))
        );

        yield* TestClock.adjust(authLookupTimeout);

        expect((yield* Fiber.join(lookup))._tag).toBe("AuthSessionError");
      })
  );

  it.effect("a sync notify past its timeout is aborted and dropped", () =>
    Effect.gen(function* notifyTimeout() {
      const sync = hangingBinding();
      const scheduled: Promise<unknown>[] = [];

      const layer = makeSyncNotifierLayer(sync.binding, (work) => {
        scheduled.push(work);
      }).pipe(Layer.provide(OtlpExporter.layerFlusher));

      yield* Effect.gen(function* notifyOnce() {
        const notifier = yield* SyncNotifier;

        yield* notifier.notify(7);
      }).pipe(Effect.provide(layer));

      yield* TestClock.adjust(syncNotifyTimeout);
      yield* Effect.promise(async () => await Promise.all(scheduled));

      expect(sync.signals[0]?.aborted).toBe(true);
    })
  );
});

const joinRequest = () =>
  new Request("https://web.test/api/join", {
    body: '{"invitation":"secret-invitation"}',
    headers: { "content-type": "application/json" },
    method: "POST",
  });

describe("Join forward to the Session binding", () => {
  it.effect("forwards the body untouched and returns the answer as is", () =>
    Effect.gen(function* joined() {
      const session = fakeBinding(() =>
        Response.json(
          { credential: "viewer", expiresAt: 300, sessionId: "session-1" },
          { status: 200 }
        )
      );

      const response = yield* joinResponse(session.binding, joinRequest());

      expect(response.status).toBe(200);
      expect(session.received[0]?.url).toBe("https://session/redeem");
      expect(yield* bodyOf(session.received[0])).toBe(
        '{"invitation":"secret-invitation"}'
      );
      expect(yield* decodeJson(yield* bodyOf(response))).toEqual({
        credential: "viewer",
        expiresAt: 300,
        sessionId: "session-1",
      });
    })
  );

  it.effect("passes a refusal through", () =>
    Effect.gen(function* refused() {
      const session = fakeBinding(() =>
        Response.json({ refusal: "already_used" }, { status: 403 })
      );

      const response = yield* joinResponse(session.binding, joinRequest());

      expect(response.status).toBe(403);
    })
  );

  it.effect("answers 503 when the Session Worker is unreachable", () =>
    Effect.gen(function* down() {
      const response = yield* joinResponse(unreachable, joinRequest());

      expect(response.status).toBe(503);
      expect(yield* decodeJson(yield* bodyOf(response))).toEqual({
        _tag: "JoinUnavailable",
      });
    })
  );
});

// `SessionControl` over the Session Worker's service binding: `POST`s to its
// control routes (the host is a placeholder), mirrored by the Worker's
// router in `apps/session/src/session.ts`.
import {
  InviteViewerResponseSchema,
  StartSessionRequestSchema,
  StartSessionResponseSchema,
} from "@repo/contracts/session-control";
import type { StartSessionRequest } from "@repo/contracts/session-control";
import { Duration, Effect, Layer, Option, Schema } from "effect";

import { env } from "./env.server";
import { bindingHeaders } from "./service-binding.server";
import type { ServiceBinding } from "./service-binding.server";
import { SessionControl } from "./session-control";
import { SessionControlError } from "./session-control-error";

const encodeStartSession = Schema.encodeEffect(
  Schema.fromJsonString(StartSessionRequestSchema)
);

const decodeStartedSession = Schema.decodeUnknownEffect(
  Schema.fromJsonString(StartSessionResponseSchema)
);

const decodeInvitation = Schema.decodeUnknownEffect(
  Schema.fromJsonString(InviteViewerResponseSchema)
);

const sessionEndedStatus = 410;

// Generous: an invite revokes the previous link, so a call cut short may
// still have taken effect; the presenter's retry issues another. Past this
// the call is aborted and fails like an unreachable Session Worker.
export const sessionControlTimeout = Duration.seconds(10);

const withControlTimeout = Effect.timeoutOrElse({
  duration: sessionControlTimeout,
  orElse: () =>
    Effect.fail(
      new SessionControlError({ cause: "Session control call timed out" })
    ),
});

// A 2xx body, decoded; anything else fails with the status as its cause.
const decodeOk = <A>(
  response: Response,
  decode: (text: string) => Effect.Effect<A, Schema.SchemaError>
) =>
  response.ok
    ? Effect.tryPromise({
        catch: (cause) => new SessionControlError({ cause }),
        try: async () => await response.text(),
      }).pipe(
        Effect.flatMap(decode),
        Effect.mapError((cause) => new SessionControlError({ cause }))
      )
    : Effect.fail(
        new SessionControlError({
          cause: `Session Worker answered ${response.status}`,
        })
      );

export const makeSessionControlLayer = (session: ServiceBinding) => {
  // The response whatever its status; transport failures fail.
  const post = Effect.fnUntraced(function* postToSession(
    path: string,
    body?: string
  ) {
    const headers = yield* bindingHeaders({
      "content-type": "application/json",
    });

    return yield* Effect.tryPromise({
      catch: (cause) => new SessionControlError({ cause }),
      try: async (signal) =>
        await session.fetch(`https://session${path}`, {
          body,
          headers,
          method: "POST",
          signal,
        }),
    });
  });

  const start = Effect.fn("SessionControl.start")(function* startSession(
    sessionId: string,
    input: StartSessionRequest
  ) {
    const body = yield* encodeStartSession(input).pipe(
      Effect.mapError((cause) => new SessionControlError({ cause }))
    );

    const response = yield* post(`/sessions/${sessionId}/start`, body);

    return yield* decodeOk(response, decodeStartedSession);
  }, withControlTimeout);

  const invite = Effect.fn("SessionControl.invite")(function* inviteViewer(
    sessionId: string
  ) {
    const response = yield* post(`/sessions/${sessionId}/invite`);

    if (response.status === sessionEndedStatus) {
      return Option.none();
    }

    return Option.some(yield* decodeOk(response, decodeInvitation));
  }, withControlTimeout);

  return Layer.succeed(SessionControl, { invite, start });
};

// The binding is read when the layer is first built, inside a request.
export const SessionControlLive = Layer.unwrap(
  Effect.sync(() => makeSessionControlLayer(env.SESSION))
);

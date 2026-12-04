// Session Worker (#28): one `SessionRoom` per live session. Reached only
// through the Website's `SESSION` service binding:
//   GET  /sessions/<id>/connect  a participant's WebSocket upgrade
//   POST /sessions/<id>/start    pins the attempt and definition, issues the
//                                presenter's credential (Website checked the
//                                assessor owns the attempt)
//   POST /sessions/<id>/invite   a new viewer invitation (same check, #39)
//   POST /redeem                 the guest's Join: invitation → viewer
//                                credential (forwarded from `/api/join`)
//
// A token's signature, session and expiry are checked here, before the
// session object is addressed: a forged token or a made-up session id never
// wakes an object (activation runs migrations, so it would cost storage). The
// object checks the rest against its storage (generation, single use).
//
// Telemetry: wide events as JSON lines to Workers Logs, no OTLP export. The
// #20 spike measured Alchemy's per-event OTLP exporters at 24-40 ms CPU on
// every wake of a session object (2-4 ms without), against a 10 ms Free-plan
// limit. The Website's side of each call still reaches PostHog with its trace.
import * as Cloudflare from "@alchemy.run/cloudflare";
import {
  InviteViewerResponseSchema,
  RedeemInvitationRequestSchema,
  RedeemInvitationResponseSchema,
  RedeemRefusedResponseSchema,
  StartSessionRequestSchema,
  StartSessionResponseSchema,
} from "@repo/contracts/session-control";
import type { RedeemRefusal } from "@repo/contracts/session-control";
import { StimulusUrlSecret } from "@repo/db/stimulus-url-secret";
import {
  serviceVersion,
  workerObservability,
  workersLogsTelemetry,
} from "@repo/observability/resources";
import {
  annotateWideEvent,
  withWideEvent,
} from "@repo/observability/wide-event";
import { withWorkerEnvironment } from "@repo/observability/worker-environment";
import * as Alchemy from "alchemy";
import { Config, Effect, Option, Schema } from "effect";
import { HttpServerRequest } from "effect/http/HttpServerRequest";
import * as ServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

import {
  SessionCredentials,
  nowInSeconds,
  offeredCredential,
} from "./session-credentials";
import { SessionRoom } from "./session-room";

const sessionPathPattern =
  /^\/sessions\/(?<sessionId>[\w-]+)\/(?<action>connect|start|invite)$/u;

const redeemPath = "/redeem";

const notFound = () => HttpServerResponse.text("Not found", { status: 404 });

const refusedUpgrade = (reason: string, status: number) =>
  annotateWideEvent({ "session.refusal": reason }).pipe(
    Effect.as(HttpServerResponse.text("Forbidden", { status }))
  );

const refusedRedeem = (refusal: RedeemRefusal) =>
  annotateWideEvent({ "session.refusal": refusal }).pipe(
    Effect.andThen(
      HttpServerResponse.json(
        Schema.encodeSync(RedeemRefusedResponseSchema)({ refusal }),
        { status: 403 }
      )
    )
  );

export default class Session extends Cloudflare.Worker<Session>()(
  "Session",
  Effect.gen(function* makeSessionProps() {
    // Signs participant credentials and invitations (`session-credentials.ts`).
    // Generated once and kept in state; replacing it only ends the sessions
    // running now.
    const credentialSecret = yield* Alchemy.Random("SessionCredentialSecret");
    const stimulusUrlSecret = yield* StimulusUrlSecret;

    return {
      env: {
        SERVICE_VERSION: yield* serviceVersion,
        SESSION_CREDENTIAL_SECRET: credentialSecret.text,
        STIMULUS_URL_SECRET: stimulusUrlSecret.text,
      },
      main: import.meta.url,
      observability: yield* workerObservability,
      // No public URL: only the Website reaches this.
      workersDev: false,
    };
  }),
  Effect.gen(function* makeSession() {
    const rooms = yield* SessionRoom;

    // The signing key is read on first use, not here: this also runs at
    // deploy, where the secret isn't set. Once per isolate.
    const credentials = yield* Effect.cached(
      Config.Redacted("SESSION_CREDENTIAL_SECRET").pipe(
        Effect.flatMap((secret) =>
          Effect.service(SessionCredentials).pipe(
            Effect.provide(SessionCredentials.layer(secret))
          )
        ),
        Effect.orDie
      )
    );

    // An upgrade with a credential signed for this session and unexpired goes
    // to the object, which checks its generation.
    const connect = Effect.fnUntraced(function* connect(
      request: HttpServerRequest,
      sessionId: string
    ) {
      const offered = offeredCredential(
        request.headers["sec-websocket-protocol"]
      );

      if (Option.isNone(offered)) {
        return yield* refusedUpgrade("no_credential", 401);
      }

      const claims = yield* (yield* credentials).verify(offered.value);

      if (Option.isNone(claims)) {
        return yield* refusedUpgrade("invalid_credential", 403);
      }

      if (claims.value.sessionId !== sessionId) {
        return yield* refusedUpgrade("wrong_session", 403);
      }

      if (claims.value.exp < (yield* nowInSeconds)) {
        return yield* refusedUpgrade("expired", 403);
      }

      return yield* rooms.getByName(sessionId).fetch(request);
    });

    const redeem = Effect.gen(function* redeem() {
      const { invitation } = yield* ServerRequest.schemaBodyJson(
        RedeemInvitationRequestSchema
      );

      const claims = yield* (yield* credentials).verifyInvitation(invitation);

      if (Option.isNone(claims)) {
        return yield* refusedRedeem("invalid");
      }

      yield* annotateWideEvent({ "session.id": claims.value.sessionId });

      if (claims.value.exp < (yield* nowInSeconds)) {
        return yield* refusedRedeem("expired");
      }

      const result = yield* rooms
        .getByName(claims.value.sessionId)
        .redeem(invitation);

      if (result._tag === "Refused") {
        return yield* refusedRedeem(result.refusal);
      }

      return yield* HttpServerResponse.json(
        yield* Schema.encodeEffect(RedeemInvitationResponseSchema)(result)
      );
    });

    return {
      fetch: Effect.gen(function* handleRequest() {
        const request = yield* HttpServerRequest;
        const { pathname } = new URL(request.url, "https://session");

        yield* annotateWideEvent({ "http.request.method": request.method });

        if (pathname === redeemPath && request.method === "POST") {
          yield* annotateWideEvent({ "session.action": "redeem" });

          return yield* redeem;
        }

        const match = sessionPathPattern.exec(pathname);
        const sessionId = match?.groups?.sessionId;
        const action = match?.groups?.action;

        if (sessionId === undefined || action === undefined) {
          return notFound();
        }

        yield* annotateWideEvent({
          "session.action": action,
          "session.id": sessionId,
        });

        if (action === "connect" && request.method === "GET") {
          return yield* connect(request, sessionId);
        }

        if (action === "start" && request.method === "POST") {
          const input = yield* ServerRequest.schemaBodyJson(
            StartSessionRequestSchema
          );

          const started = yield* rooms
            .getByName(sessionId)
            .start(sessionId, input);

          return yield* HttpServerResponse.json(
            yield* Schema.encodeEffect(StartSessionResponseSchema)(started)
          );
        }

        if (action === "invite" && request.method === "POST") {
          const invited = yield* rooms.getByName(sessionId).invite();

          if (invited._tag === "SessionEnded") {
            return HttpServerResponse.text("Session ended", { status: 410 });
          }

          return yield* HttpServerResponse.json(
            yield* Schema.encodeEffect(InviteViewerResponseSchema)(invited)
          );
        }

        return notFound();
      }).pipe(
        // Neither error's message is recorded: a body's decode error can echo
        // the invitation.
        Effect.catchTags({
          SchemaError: () =>
            Effect.succeed(
              HttpServerResponse.text("Invalid request", { status: 400 })
            ),
          SessionAttemptMismatchError: () =>
            Effect.succeed(
              HttpServerResponse.text("Session runs another attempt", {
                status: 409,
              })
            ),
          SessionNotInitializedError: () => Effect.succeed(notFound()),
        }),
        Effect.tap((response) =>
          annotateWideEvent({ "http.response.status_code": response.status })
        ),
        withWideEvent("session.request"),
        withWorkerEnvironment
      ),
    };
  }).pipe(Effect.provide(workersLogsTelemetry))
) {}

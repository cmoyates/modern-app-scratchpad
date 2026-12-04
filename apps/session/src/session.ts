// Session Worker (#28): one `SessionRoom` per live session. Reached only
// through the Website's `SESSION` service binding, which checks access first:
//   GET  /sessions/<id>/connect  a participant's WebSocket upgrade, forwarded
//                                to the session object untouched (it checks
//                                the credential)
//   POST /sessions/<id>/start    pins the attempt and definition, issues the
//                                participants' credentials
//
// Telemetry: wide events as JSON lines to Workers Logs, no OTLP export. The
// #20 spike measured Alchemy's per-event OTLP exporters at 24-40 ms CPU on
// every wake of a session object (2-4 ms without), against a 10 ms Free-plan
// limit. The Website's side of each call still reaches PostHog with its trace.
import * as Cloudflare from "@alchemy.run/cloudflare";
import {
  StartSessionRequestSchema,
  StartSessionResponseSchema,
} from "@repo/contracts/session-control";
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
import { Effect, Schema } from "effect";
import { HttpServerRequest } from "effect/http/HttpServerRequest";
import * as ServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

import { SessionRoom } from "./session-room";

const sessionPathPattern =
  /^\/sessions\/(?<sessionId>[\w-]+)\/(?<action>connect|start)$/u;

const notFound = () => HttpServerResponse.text("Not found", { status: 404 });

export default class Session extends Cloudflare.Worker<Session>()(
  "Session",
  Effect.gen(function* makeSessionProps() {
    // Signs participant credentials (`session-credentials.ts`). Generated once
    // and kept in state; replacing it only ends the sessions running now.
    const credentialSecret = yield* Alchemy.Random("SessionCredentialSecret");

    const observability = yield* workerObservability;

    return {
      env: {
        SERVICE_VERSION: yield* serviceVersion,
        SESSION_CREDENTIAL_SECRET: credentialSecret.text,
      },
      main: import.meta.url,
      // Invocation logs off: they record the request, and a socket upgrade's
      // `Sec-WebSocket-Protocol` header carries the credential (seen in
      // `wrangler tail`; Cloudflare documents no per-header redaction). The
      // wide events carry what's needed.
      observability: {
        ...observability,
        logs: { ...observability.logs, invocationLogs: false },
      },
      // No public URL: only the Website, after its own checks, reaches this.
      workersDev: false,
    };
  }),
  Effect.gen(function* makeSession() {
    const rooms = yield* SessionRoom;

    return {
      fetch: Effect.gen(function* handleRequest() {
        const request = yield* HttpServerRequest;

        const match = sessionPathPattern.exec(
          new URL(request.url, "https://session").pathname
        );

        yield* annotateWideEvent({ "http.request.method": request.method });

        const sessionId = match?.groups?.sessionId;
        const action = match?.groups?.action;

        if (sessionId === undefined || action === undefined) {
          return notFound();
        }

        const room = rooms.getByName(sessionId);

        yield* annotateWideEvent({
          "session.action": action,
          "session.id": sessionId,
        });

        if (action === "connect" && request.method === "GET") {
          return yield* room.fetch(request);
        }

        if (action === "start" && request.method === "POST") {
          const input = yield* ServerRequest.schemaBodyJson(
            StartSessionRequestSchema
          );

          const started = yield* room.start(sessionId, input);

          return yield* HttpServerResponse.json(
            yield* Schema.encodeEffect(StartSessionResponseSchema)(started)
          );
        }

        return notFound();
      }).pipe(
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

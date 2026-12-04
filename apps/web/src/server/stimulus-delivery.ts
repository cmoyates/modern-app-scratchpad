import { StimulusUrls, nowInSeconds } from "@repo/contracts/stimulus-urls";
// Serves a stimulus image to whoever holds a valid signed URL
// (`stimulus-urls.ts`). Testable: the route supplies the live bucket and
// secret, tests supply fakes. One `stimulus.get` wide event per request,
// carrying the asset id and outcome, never the URL or signature.
import { StimulusAssetIdSchema } from "@repo/domain/assessment-library";
import {
  annotateWideEvent,
  withWideEvent,
} from "@repo/observability/wide-event";
import { Effect, Option, Schema } from "effect";

import { StimulusStore } from "./stimulus-store";

const isAssetId = Schema.is(StimulusAssetIdSchema);

const denied = (status: number, tag: string) =>
  Response.json({ _tag: tag }, { status });

export const stimulusResponse = (request: Request, assetId: string) =>
  Effect.gen(function* serveStimulus() {
    if (!isAssetId(assetId)) {
      yield* annotateWideEvent({ "stimulus.url": "invalid" });

      return denied(404, "NotFound");
    }

    yield* annotateWideEvent({ "stimulus.asset_id": assetId });

    const urls = yield* StimulusUrls;
    const query = new URL(request.url).searchParams;
    const check = yield* urls.check(assetId, query);

    yield* annotateWideEvent({ "stimulus.url": check });

    if (check !== "valid") {
      return denied(403, "Forbidden");
    }

    const store = yield* StimulusStore;
    const found = yield* store.get(assetId);

    if (Option.isNone(found)) {
      return denied(404, "NotFound");
    }

    const { body, contentType, size } = found.value;

    yield* annotateWideEvent({ "stimulus.bytes": size });

    // A checked URL's `exp` is a valid, future Unix time.
    const secondsLeft = Number(query.get("exp")) - (yield* nowInSeconds);

    return new Response(body, {
      headers: {
        // Only this browser keeps a copy, and not past the URL's expiry.
        "cache-control": `private, max-age=${secondsLeft}`,
        "content-length": String(size),
        "content-type": contentType,
        "x-content-type-options": "nosniff",
      },
    });
  }).pipe(
    Effect.tap((response) =>
      annotateWideEvent({ "http.response.status_code": response.status })
    ),
    withWideEvent("stimulus.get"),
    Effect.withErrorReporting,
    Effect.withSpan("api.stimuli"),
    // Reported above with its cause; the client only learns to retry.
    Effect.catchTag("StimulusStoreError", () =>
      Effect.succeed(denied(503, "Unavailable"))
    )
  );

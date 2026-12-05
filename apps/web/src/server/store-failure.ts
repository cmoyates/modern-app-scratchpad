import { annotateWideEvent } from "@repo/observability/wide-event";
import { Cause, Effect, ErrorReporter } from "effect";
import type { Cause as CauseTypes } from "effect";

// A store failure (D1, the Session Worker): the cause goes on the call's wide
// event and to error tracking, and is never sent. Clients get `unavailable`
// and only learn to retry. Use as the handler of `Effect.catchTag`.
export const failAsUnavailable =
  <Unavailable extends CauseTypes.YieldableError>(
    unavailable: () => Unavailable
  ) =>
  (error: Error & { readonly cause?: unknown }) =>
    Effect.gen(function* reportStoreFailure() {
      const [cause] = Cause.prettyErrors(Cause.fail(error.cause ?? error));

      yield* annotateWideEvent({
        "error.cause.message": cause?.message,
        "error.cause.type": cause?.name,
      });
      yield* ErrorReporter.report(Cause.fail(error));

      return yield* unavailable();
    });

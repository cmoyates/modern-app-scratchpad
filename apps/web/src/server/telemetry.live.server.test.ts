// The settings the Website hands to PostHog and to its wide events, chosen by
// the test instead of read from `env`.
import { describe, expect, it } from "@effect/vitest";
import { withWideEvent } from "@repo/observability/wide-event";
import { Effect, Layer, Logger, Option, Redacted } from "effect";

import {
  makePostHogSettings,
  makeWideEventEnvironment,
} from "./telemetry.live.server";

describe("makePostHogSettings", () => {
  it("has no token when POSTHOG_PROJECT_TOKEN is unset, so nothing is exported", () => {
    const settings = makePostHogSettings({});

    expect(Option.isNone(settings.token)).toBe(true);
  });

  it("wraps a configured token in Redacted, never a plain string", () => {
    const settings = makePostHogSettings({ POSTHOG_PROJECT_TOKEN: "phc_test" });

    expect(Option.isSome(settings.token)).toBe(true);

    const token = Option.getOrThrow(settings.token);

    expect(Redacted.isRedacted(token)).toBe(true);
    expect(Redacted.value(token)).toBe("phc_test");
    expect(JSON.stringify(token)).not.toContain("phc_test");
  });

  it("names the service web and takes environment and version from the stage and version", () => {
    const settings = makePostHogSettings({
      ALCHEMY_STAGE: "live_test",
      SERVICE_VERSION: "abc123",
    });

    expect(settings.serviceName).toBe("web");
    expect(settings.environment).toBe("live_test");
    expect(settings.version).toBe("abc123");
  });
});

describe("makeWideEventEnvironment", () => {
  it.effect("puts the stage and version on every wide event", () =>
    Effect.gen(function* wideEventCarriesEnvironment() {
      const logged: string[] = [];

      yield* Effect.void.pipe(
        withWideEvent("test.unit"),
        Effect.provide(
          Layer.mergeAll(
            makeWideEventEnvironment({
              ALCHEMY_STAGE: "live_test",
              SERVICE_VERSION: "abc123",
            }),
            Logger.layer([
              Logger.make((options) => {
                logged.push(
                  JSON.stringify(Logger.formatStructured.log(options))
                );
              }),
            ])
          )
        )
      );

      expect(logged).toHaveLength(1);

      const [line] = logged;

      expect(line).toContain('"deployment.environment.name":"live_test"');
      expect(line).toContain('"service.version":"abc123"');
    })
  );
});

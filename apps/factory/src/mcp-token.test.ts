import { expect, it } from "@effect/vitest";
import { Effect, Redacted } from "effect";

import { bearerTokenMatches } from "./mcp-token";

const expected = Redacted.make("factory-token-for-tests");

it.effect("accepts the token as a bearer credential", () =>
  Effect.gen(function* acceptsToken() {
    expect(
      yield* bearerTokenMatches("Bearer factory-token-for-tests", expected)
    ).toBe(true);
  })
);

it.effect("refuses a wrong, longer, prefixed, unschemed or missing token", () =>
  Effect.gen(function* refusesOthers() {
    const results = yield* Effect.forEach(
      [
        "Bearer factory-token-for-test",
        "Bearer factory-token-for-tests2",
        "Bearer  factory-token-for-tests",
        "factory-token-for-tests",
        "Basic factory-token-for-tests",
        "Bearer ",
        undefined,
      ],
      (authorization) => bearerTokenMatches(authorization, expected),
      { concurrency: "unbounded" }
    );

    expect(results).toStrictEqual([
      false,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
  })
);

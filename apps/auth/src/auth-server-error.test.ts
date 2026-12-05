import { expect, it } from "@effect/vitest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

import { AuthServerError } from "./auth-server-error";

const response = HttpServerResponse.empty({ status: 500 });

// The message is what reaches the wide event and PostHog: the status and a
// defect's class only, never Better Auth's text.
it("says the status only", () => {
  expect(new AuthServerError({ response, status: 503 }).message).toBe(
    "Auth answered 503"
  );
});

it("names a rejected handler's error class", () => {
  expect(
    new AuthServerError({ defectType: "TypeError", response, status: 500 })
      .message
  ).toBe("Auth answered 500 (TypeError)");
});

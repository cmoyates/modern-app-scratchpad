import { describe, expect, it } from "@effect/vitest";

import { loggablePath } from "./auth-logging";

describe("loggablePath", () => {
  it("replaces a reset token in the path", () => {
    const token = ["reset", "token", String(Date.now())].join("-");

    expect(loggablePath(`/api/auth/reset-password/${token}`)).toBe(
      "/api/auth/reset-password/:token"
    );
  });

  it("keeps what follows the token", () => {
    expect(loggablePath("/api/auth/reset-password/abc/extra")).toBe(
      "/api/auth/reset-password/:token/extra"
    );
  });

  it.each([
    "/api/auth/get-session",
    "/api/auth/sign-in/email",
    "/api/auth/callback/google",
    "/api/auth/reset-password",
  ])("leaves %s as it is", (path) => {
    expect(loggablePath(path)).toBe(path);
  });
});

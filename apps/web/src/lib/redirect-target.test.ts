import { describe, expect, it } from "@effect/vitest";

import { fallbackRedirect, safeRedirectPath } from "./redirect-target";

describe("safeRedirectPath", () => {
  it.each([
    "/subjects",
    "/subjects/abc-123",
    "/attempts/abc/results",
    "/subjects?q=x#top",
    "/",
  ])("accepts the same-site path %s", (path) => {
    expect(safeRedirectPath(path)).toBe(path);
  });

  it.each([
    "https://evil.example",
    "http://evil.example/subjects",
    "//evil.example",
    "//evil.example/subjects",
    "/\\evil.example",
    "/\t/evil.example",
    // oxlint-disable-next-line no-script-url -- the rejected input under test
    "javascript:alert(1)",
    "subjects",
    "",
    undefined,
  ])("falls back for %s", (value) => {
    expect(safeRedirectPath(value)).toBe(fallbackRedirect);
  });
});

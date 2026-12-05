// The first DOM test: proves the `dom` project (happy-dom, `renderHook`)
// runs a hook against `window` and the real `fetch`, answered by MSW at the
// network layer. The rest of `current-user.ts`'s behaviour is #94's.
import { renderHook, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { useCurrentUser } from "./current-user";

const server = setupServer();

beforeAll(() => {
  server.listen({ onUnhandledFrame: "error" });
});

afterEach(() => {
  server.resetHandlers();
});

afterAll(() => {
  server.close();
});

describe("useCurrentUser", () => {
  it("is loading, then ready with nobody when /api/me answers 401", async () => {
    server.use(
      http.get("*/api/me", () => new HttpResponse(null, { status: 401 }))
    );

    const { result } = renderHook(() => useCurrentUser());

    expect(result.current).toEqual({ status: "loading" });

    await waitFor(() => {
      expect(result.current).toEqual({ status: "ready", user: null });
    });
  });
});

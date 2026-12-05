// The first DOM test: proves the `dom` project (happy-dom, `renderHook`)
// runs a hook against `window` and the real `fetch`, answered by MSW at the
// network layer. The rest of `current-user.ts`'s behaviour is #94's.
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { announceSessionChange, useCurrentUser } from "./current-user";

const ada = {
  email: "ada@example.com",
  id: "owner-1",
  image: null,
  name: "Ada",
};

const server = setupServer();

beforeAll(() => {
  server.listen({ onUnhandledFrame: "error" });
});

afterEach(() => {
  // Unmount each test's hook: a mounted one still answers the session event.
  cleanup();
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

  it("is ready with the user when /api/me answers 200", async () => {
    server.use(http.get("*/api/me", () => HttpResponse.json(ada)));

    const { result } = renderHook(() => useCurrentUser());

    await waitFor(() => {
      expect(result.current).toEqual({ status: "ready", user: ada });
    });
  });

  it("is unavailable when /api/me answers 500", async () => {
    // A body shaped like a user: only the status check keeps it from being
    // read as one (an empty body would fail to parse either way).
    server.use(
      http.get("*/api/me", () => HttpResponse.json(ada, { status: 500 }))
    );

    const { result } = renderHook(() => useCurrentUser());

    await waitFor(() => {
      expect(result.current).toEqual({ status: "unavailable" });
    });
  });

  it("is unavailable when the network fails", async () => {
    server.use(http.get("*/api/me", () => HttpResponse.error()));

    const { result } = renderHook(() => useCurrentUser());

    await waitFor(() => {
      expect(result.current).toEqual({ status: "unavailable" });
    });
  });

  it("loads again on announceSessionChange and picks up the new answer", async () => {
    let signedIn = false;
    let requests = 0;
    server.use(
      http.get("*/api/me", () => {
        requests += 1;

        return signedIn
          ? HttpResponse.json(ada)
          : new HttpResponse(null, { status: 401 });
      })
    );

    const { result } = renderHook(() => useCurrentUser());

    await waitFor(() => {
      expect(result.current).toEqual({ status: "ready", user: null });
    });
    expect(requests).toBe(1);

    signedIn = true;
    act(() => {
      announceSessionChange();
    });

    await waitFor(() => {
      expect(result.current).toEqual({ status: "ready", user: ada });
    });
    expect(requests).toBe(2);
  });

  it("does not reload on announceSessionChange after unmount", async () => {
    let requests = 0;
    server.use(
      http.get("*/api/me", () => {
        requests += 1;

        return new HttpResponse(null, { status: 401 });
      })
    );

    const { result, unmount } = renderHook(() => useCurrentUser());

    await waitFor(() => {
      expect(result.current).toEqual({ status: "ready", user: null });
    });

    unmount();
    announceSessionChange();

    // A stray reload would have sent its request before this second hook's,
    // so once the second hook is ready the count is final: 1 + 1, not 3.
    const second = renderHook(() => useCurrentUser());

    await waitFor(() => {
      expect(second.result.current).toEqual({ status: "ready", user: null });
    });
    expect(requests).toBe(2);
  });

  it("ignores a response that arrives after unmount", async () => {
    const gate = Promise.withResolvers<undefined>();
    const answered = Promise.withResolvers<undefined>();
    server.use(
      http.get("*/api/me", async () => {
        await gate.promise;
        answered.resolve(undefined);

        return HttpResponse.json(ada);
      })
    );

    const { result, unmount } = renderHook(() => useCurrentUser());

    unmount();
    gate.resolve(undefined);
    await answered.promise;

    expect(result.current).toEqual({ status: "loading" });
  });
});

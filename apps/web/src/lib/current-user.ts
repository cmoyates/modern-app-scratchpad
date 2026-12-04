// The signed-in user, from `/api/me`, kept fresh across the page: whoever
// signs in or out calls `announceSessionChange`, and every reader reloads.
// Plain `fetch`, no Better Auth client: the nav uses it on every page.
import type { SignedInUser } from "@repo/domain/auth";
import { useEffect, useState } from "react";

const sessionChangeEvent = "app:session-change";

export type CurrentUserState =
  | { readonly status: "loading" }
  | { readonly status: "unavailable" }
  | { readonly status: "ready"; readonly user: SignedInUser | null };

const nobody: SignedInUser | null = null;

const fetchCurrentUser = async () => {
  const response = await fetch("/api/me");

  if (response.status === 401) {
    return nobody;
  }

  if (!response.ok) {
    throw new Error(`/api/me answered ${response.status}`);
  }

  // Trusted, not decoded: `/api/me` encodes `SignedInUserSchema` on a 200,
  // and Schema would land in the entry chunk.
  return await response.json<SignedInUser>();
};

export const announceSessionChange = () => {
  window.dispatchEvent(new Event(sessionChangeEvent));
};

export const useCurrentUser = () => {
  const [state, setState] = useState<CurrentUserState>({ status: "loading" });

  useEffect(() => {
    let isMounted = true;

    const load = async () => {
      try {
        const user = await fetchCurrentUser();

        if (isMounted) {
          setState({ status: "ready", user });
        }
      } catch {
        if (isMounted) {
          setState({ status: "unavailable" });
        }
      }
    };

    const reload = () => {
      void load();
    };

    reload();
    window.addEventListener(sessionChangeEvent, reload);

    return () => {
      isMounted = false;
      window.removeEventListener(sessionChangeEvent, reload);
    };
  }, []);

  return state;
};

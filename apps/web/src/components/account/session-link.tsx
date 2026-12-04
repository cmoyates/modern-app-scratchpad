import { Link } from "@tanstack/react-router";

import { useCurrentUser } from "../../lib/current-user";

// The nav's account entry: who is signed in, or an invitation to sign in.
// "Account" until `/api/me` answers (and during SSR, so hydration matches).
export const SessionLink = () => {
  const current = useCurrentUser();

  let label = "Account";

  if (current.status === "ready") {
    label = current.user === null ? "Sign in" : current.user.name;
  }

  return <Link to="/account">{label}</Link>;
};

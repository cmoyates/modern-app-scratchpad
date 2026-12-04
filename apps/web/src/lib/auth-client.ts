// Better Auth's browser client, for the account forms only: keep it out of
// `__root` and route definitions so it stays in the account chunk. Same
// origin, default base path (`/api/auth`), which the Website forwards to the
// Auth Worker. Built on first use, never at module scope (SSR imports this).
import { createAuthClient } from "better-auth/client";

let authClient: ReturnType<typeof createAuthClient> | undefined;

export const getAuthClient = () => {
  authClient ??= createAuthClient();

  return authClient;
};

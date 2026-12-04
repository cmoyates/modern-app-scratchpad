// Better Auth's routes, served by the Auth Worker. The request goes over
// unchanged (same URL, so the public origin), and redirects come back to the
// browser instead of being followed here (OAuth callbacks answer with 302s).
import { createFileRoute } from "@tanstack/react-router";

import { env } from "../server/env.server";

const forwardToAuth = async ({ request }: { request: Request }) =>
  await env.AUTH.fetch(new Request(request, { redirect: "manual" }));

export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: forwardToAuth,
      POST: forwardToAuth,
    },
  },
});

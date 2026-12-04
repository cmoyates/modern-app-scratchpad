import { RegistryProvider } from "@effect/atom-react";
import { createFileRoute } from "@tanstack/react-router";

import { GuestJoin } from "../components/join/guest-join";

// The guest's page (#39): no account and no assessor chrome. Opened from
// `/join#<invitation>`; the fragment never reaches a server. The registry is
// here, not in `__root`, to keep the atom runtime out of the shared entry.
const JoinPage = () => (
  <main>
    <h1>Join the session</h1>
    <RegistryProvider>
      <GuestJoin />
    </RegistryProvider>
  </main>
);

// SSR mode: off. Everything here is browser state: the link's fragment, the
// stored seat and its socket.
export const Route = createFileRoute("/join")({
  component: JoinPage,
  head: () => ({
    meta: [
      { title: "Join · Modern App Scratchpad" },
      // A link preview or crawler has nothing to index or follow here.
      { content: "noindex, nofollow", name: "robots" },
    ],
  }),
  ssr: false,
});

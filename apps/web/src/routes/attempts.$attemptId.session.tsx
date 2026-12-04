import { RegistryProvider } from "@effect/atom-react";
import { createFileRoute } from "@tanstack/react-router";

import { PresenterSession } from "../components/assessment/presenter-session";

// The presenter's live session for an attempt (#30). The component takes the
// attempt live (`startAttemptSession`), never a loader: a preload on hover
// would start it. The registry is here, not in `__root`, to keep the atom
// runtime out of the shared entry.
const PresenterSessionPage = () => {
  const { attemptId } = Route.useParams();

  return (
    <RegistryProvider>
      <PresenterSession attemptId={attemptId} />
    </RegistryProvider>
  );
};

// SSR mode: off. The session is a browser socket.
export const Route = createFileRoute("/attempts/$attemptId/session")({
  component: PresenterSessionPage,
  head: () => ({ meta: [{ title: "Live session · Modern App Scratchpad" }] }),
  ssr: false,
  staticData: { layout: "bare" },
});

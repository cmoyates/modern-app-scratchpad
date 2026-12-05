import { RegistryProvider } from "@effect/atom-react";
import { createFileRoute } from "@tanstack/react-router";

import { AttemptResults } from "../components/assessment/attempt-results";

// One attempt's results (#145). The registry is here, not in `__root`, to
// keep the atom runtime out of the shared entry. Browser-only, like the
// session route: the RPC client reads `window`.
const AttemptResultsPage = () => {
  const { attemptId } = Route.useParams();

  return (
    <RegistryProvider>
      <AttemptResults attemptId={attemptId} />
    </RegistryProvider>
  );
};

export const Route = createFileRoute("/attempts/$attemptId/results")({
  component: AttemptResultsPage,
  head: () => ({ meta: [{ title: "Results · Modern App Scratchpad" }] }),
  ssr: false,
});

import { RegistryProvider } from "@effect/atom-react";
import { createFileRoute } from "@tanstack/react-router";

import { AttemptResults } from "../components/assessment/attempt-results";

// One attempt's results (#145): every question, the answer given and how it
// was reached. The registry is here, not in `__root`, to keep the atom runtime
// out of the shared entry. Nothing is read in a loader: the owner's session
// cookie only exists in the browser's calls to `/api/assessor`.
const AttemptResultsPage = () => {
  const { attemptId } = Route.useParams();

  return (
    <RegistryProvider>
      <AttemptResults attemptId={attemptId} />
    </RegistryProvider>
  );
};

// SSR mode: off. The data is the owner's, fetched from the browser.
export const Route = createFileRoute("/attempts/$attemptId/results")({
  component: AttemptResultsPage,
  head: () => ({
    meta: [{ title: "Attempt results · Modern App Scratchpad" }],
  }),
  ssr: false,
});

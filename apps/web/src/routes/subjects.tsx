import { RegistryProvider } from "@effect/atom-react";
import { createFileRoute } from "@tanstack/react-router";

import { SubjectsScreen } from "../components/subjects/subjects-screen";

// The assessor's subjects (#155). The registry is here, not in `__root`, to
// keep the atom runtime out of the shared entry.
const SubjectsPage = () => (
  <RegistryProvider>
    <SubjectsScreen />
  </RegistryProvider>
);

// SSR mode: off. The list is read in the browser, with the session cookie.
export const Route = createFileRoute("/subjects")({
  component: SubjectsPage,
  head: () => ({ meta: [{ title: "Subjects · Modern App Scratchpad" }] }),
  ssr: false,
});

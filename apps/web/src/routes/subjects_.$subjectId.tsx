import { RegistryProvider } from "@effect/atom-react";
import { createFileRoute } from "@tanstack/react-router";

import { SubjectDetail } from "../components/subjects/subject-detail";

// One subject (#156). The registry is here, not in `__root`, to keep the atom
// runtime out of the shared entry. The `_` after `subjects` keeps this a
// sibling of the list route, not a child that would need an `<Outlet />`.
const SubjectPage = () => {
  const { subjectId } = Route.useParams();

  return (
    <RegistryProvider>
      <SubjectDetail subjectId={subjectId} />
    </RegistryProvider>
  );
};

// SSR mode: off. The data is the owner's, fetched from the browser.
export const Route = createFileRoute("/subjects_/$subjectId")({
  component: SubjectPage,
  head: () => ({ meta: [{ title: "Subject · Modern App Scratchpad" }] }),
  ssr: false,
});

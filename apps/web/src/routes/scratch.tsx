import { RegistryProvider, useAtom } from "@effect/atom-react";
import { createFileRoute } from "@tanstack/react-router";

import { Textarea } from "../design-system/components/textarea";
import { scratchDraftAtom } from "../lib/scratch-draft-atom";

const ScratchDraft = () => {
  const [draft, setDraft] = useAtom(scratchDraftAtom);

  return (
    <Textarea
      aria-label="Scratch draft"
      className="mt-2 min-h-60"
      value={draft}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
    />
  );
};

// The registry lives here, not in `__root`: there it would put the atom
// runtime in the shared entry (+10 kB gzip on every page).
const ScratchPage = () => (
  <main>
    <h1>Scratch</h1>
    <p>Saved only in this browser.</p>
    <RegistryProvider>
      <ScratchDraft />
    </RegistryProvider>
  </main>
);

// SSR mode: off. The draft is browser-local state (an atom over
// localStorage), so nothing is rendered on the server.
export const Route = createFileRoute("/scratch")({
  component: ScratchPage,
  head: () => ({ meta: [{ title: "Scratch · Modern App Scratchpad" }] }),
  ssr: false,
});

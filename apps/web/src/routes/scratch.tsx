import { createFileRoute, getRouteApi } from "@tanstack/react-router";
import { useState } from "react";

const draftStorageKey = "scratch-draft";
const routeApi = getRouteApi("/scratch");

const ScratchPage = () => {
  const { savedDraft } = routeApi.useLoaderData();
  const [draft, setDraft] = useState(savedDraft);

  return (
    <main>
      <h1>Scratch</h1>
      <p>Saved only in this browser.</p>
      <textarea
        aria-label="Scratch draft"
        rows={10}
        cols={60}
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          localStorage.setItem(draftStorageKey, event.target.value);
        }}
      />
    </main>
  );
};

// SSR mode: off. This page is browser-local state only (localStorage), so the
// loader and component run on the client and nothing is rendered on the server.
export const Route = createFileRoute("/scratch")({
  component: ScratchPage,
  head: () => ({ meta: [{ title: "Scratch · Modern App Scratchpad" }] }),
  loader: () => ({ savedDraft: localStorage.getItem(draftStorageKey) ?? "" }),
  pendingComponent: () => <p>Loading local draft…</p>,
  ssr: false,
});

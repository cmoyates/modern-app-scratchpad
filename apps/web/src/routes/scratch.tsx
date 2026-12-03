import { createFileRoute } from "@tanstack/react-router"
import { useState } from "react"

const draftStorageKey = "scratch-draft"

// SSR mode: off. This page is browser-local state only (localStorage), so the
// loader and component run on the client and nothing is rendered on the server.
export const Route = createFileRoute("/scratch")({
  ssr: false,
  loader: () => ({ savedDraft: localStorage.getItem(draftStorageKey) ?? "" }),
  head: () => ({ meta: [{ title: "Scratch · Modern App Scratchpad" }] }),
  pendingComponent: () => <p>Loading local draft…</p>,
  component: ScratchPage
})

function ScratchPage() {
  const { savedDraft } = Route.useLoaderData()
  const [draft, setDraft] = useState(savedDraft)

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
          setDraft(event.target.value)
          localStorage.setItem(draftStorageKey, event.target.value)
        }}
      />
    </main>
  )
}

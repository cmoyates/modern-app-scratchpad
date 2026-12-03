import { NoteSearchSchema, defaultNoteSort } from "@repo/contracts";
import {
  createFileRoute,
  getRouteApi,
  stripSearchParams,
  useRouter,
} from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Schema } from "effect";
import { useState } from "react";

import { createNote, listNotes } from "../server/notes.functions";

const routeApi = getRouteApi("/notes");

const NotesPage = () => {
  const notes = routeApi.useLoaderData();
  const search = routeApi.useSearch();
  const navigate = routeApi.useNavigate();
  const router = useRouter();
  const createNoteFn = useServerFn(createNote);
  const [title, setTitle] = useState("");

  return (
    <main>
      <h1>Notes</h1>

      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const trimmedTitle = title.trim();
          if (trimmedTitle.length === 0) {
            return;
          }
          await createNoteFn({
            data: { id: crypto.randomUUID(), title: trimmedTitle },
          });
          setTitle("");
          await router.invalidate({ sync: true });
        }}
      >
        <input
          aria-label="New note title"
          placeholder="New note…"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
        <button type="submit">Add</button>
      </form>

      <form onSubmit={(event) => event.preventDefault()}>
        <input
          aria-label="Filter notes"
          placeholder="Filter…"
          defaultValue={search.q ?? ""}
          onChange={(event) =>
            navigate({
              replace: true,
              search: (previous) => ({
                ...previous,
                q: event.target.value || undefined,
              }),
            })
          }
        />
        <select
          aria-label="Sort notes"
          value={search.sort}
          onChange={(event) =>
            navigate({
              search: (previous) => ({
                ...previous,
                sort: event.target.value === "oldest" ? "oldest" : "newest",
              }),
            })
          }
        >
          <option value="newest">Newest</option>
          <option value="oldest">Oldest</option>
        </select>
      </form>

      <ul>
        {notes.map((note) => (
          <li key={note.id}>
            {note.title} <small>{note.createdAt}</small>
          </li>
        ))}
      </ul>
    </main>
  );
};

// SSR mode: full (default). Search params are validated by the shared Effect
// schema and drive the loader through loaderDeps.
export const Route = createFileRoute("/notes")({
  component: NotesPage,
  head: () => ({ meta: [{ title: "Notes · Modern App Scratchpad" }] }),
  loader: ({ deps }) => listNotes({ data: deps }),
  loaderDeps: ({ search }) => search,
  search: { middlewares: [stripSearchParams({ sort: defaultNoteSort })] },
  validateSearch: Schema.toStandardSchemaV1(NoteSearchSchema),
});

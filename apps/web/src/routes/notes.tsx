import type { Note } from "@repo/domain/notes";
import { defaultNoteSort, NoteSearchSchema } from "@repo/domain/notes";
import { ilike, useLiveQuery } from "@tanstack/react-db";
import type { Transaction } from "@tanstack/react-db";
import {
  createFileRoute,
  getRouteApi,
  stripSearchParams,
} from "@tanstack/react-router";
import { Schema } from "effect";
import { useState } from "react";

import { Button } from "../design-system/components/button";
import { Checkbox } from "../design-system/components/checkbox";
import { Input } from "../design-system/components/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "../design-system/components/native-select";
import { notesCollection } from "../lib/notes-collection";

const routeApi = getRouteApi("/notes");

// Writes apply optimistically; a rejected one rolls back on its own, so the
// page only has to say why.
const useWriteError = () => {
  const [writeError, setWriteError] = useState<string>();

  const track = async (transaction: Transaction) => {
    setWriteError(undefined);

    try {
      await transaction.when("settled");
    } catch (error) {
      setWriteError(error instanceof Error ? error.message : String(error));
    }
  };

  return { track, writeError };
};

const NoteItem = ({
  note,
  onWrite,
}: {
  note: Note;
  onWrite: (transaction: Transaction) => void;
}) => (
  <li>
    <label>
      <Checkbox
        checked={note.done}
        onCheckedChange={() => {
          onWrite(
            notesCollection.update(note.id, (draft) => {
              draft.done = !draft.done;
            })
          );
        }}
      />{" "}
      {note.done ? <s>{note.title}</s> : note.title}
    </label>{" "}
    <small>{note.createdAt}</small>{" "}
    <Button
      variant="outline"
      size="sm"
      aria-label={`Delete ${note.title}`}
      onClick={() => {
        // oxlint-disable-next-line typescript/no-unsafe-argument -- TanStack DB types `delete`'s transaction as Transaction<any>
        onWrite(notesCollection.delete(note.id));
      }}
    >
      Delete
    </Button>
  </li>
);

const NotesPage = () => {
  const search = routeApi.useSearch();
  const navigate = routeApi.useNavigate();
  const [title, setTitle] = useState("");
  const { track, writeError } = useWriteError();
  const filter = search.q?.trim();

  const { data: notes } = useLiveQuery({
    query: (q) => {
      const allNotes = q.from({ note: notesCollection });

      const matching =
        filter === undefined || filter === ""
          ? allNotes
          : allNotes.where(({ note }) => ilike(note.title, `%${filter}%`));

      const direction = search.sort === "newest" ? "desc" : "asc";

      return matching
        .orderBy(({ note }) => note.createdAt, direction)
        .orderBy(({ note }) => note.id, direction);
    },
  });

  const onWrite = (transaction: Transaction) => {
    void track(transaction);
  };

  return (
    <main>
      <h1>Notes</h1>

      <form
        className="my-4 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const trimmedTitle = title.trim();

          if (trimmedTitle.length === 0) {
            return;
          }

          onWrite(
            notesCollection.insert({
              createdAt: new Date().toISOString(),
              done: false,
              id: crypto.randomUUID(),
              title: trimmedTitle,
            })
          );
          setTitle("");
        }}
      >
        <Input
          aria-label="New note title"
          placeholder="New note…"
          value={title}
          onValueChange={setTitle}
        />
        <Button type="submit">Add</Button>
      </form>

      <form
        className="my-4 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <Input
          aria-label="Filter notes"
          placeholder="Filter…"
          defaultValue={search.q ?? ""}
          onValueChange={(value) => {
            void navigate({
              replace: true,
              search: (previous) => ({
                ...previous,
                q: value || undefined,
              }),
            });
          }}
        />
        <NativeSelect
          className="shrink-0"
          aria-label="Sort notes"
          value={search.sort}
          onChange={(event) => {
            void navigate({
              search: (previous) => ({
                ...previous,
                sort: event.target.value === "oldest" ? "oldest" : "newest",
              }),
            });
          }}
        >
          <NativeSelectOption value="newest">Newest</NativeSelectOption>
          <NativeSelectOption value="oldest">Oldest</NativeSelectOption>
        </NativeSelect>
      </form>

      {writeError === undefined ? null : (
        <p role="alert">Change not saved: {writeError}</p>
      )}

      <ul>
        {notes.map((note) => (
          <NoteItem key={note.id} note={note} onWrite={onWrite} />
        ))}
      </ul>
    </main>
  );
};

// Client-only: TanStack DB has no SSR. The collection syncs in the browser,
// and search params filter and sort it locally.
export const Route = createFileRoute("/notes")({
  component: NotesPage,
  head: () => ({ meta: [{ title: "Notes · Modern App Scratchpad" }] }),
  // Lazy import keeps TanStack DB and the RPC client out of the shared entry
  // (route options ship with it; only the component is split). The router's
  // `defaultPreload: "intent"` fetches this chunk on link hover.
  loader: async () => {
    const { notesCollection: collection } =
      await import("../lib/notes-collection");

    await collection.preload();
  },
  search: { middlewares: [stripSearchParams({ sort: defaultNoteSort })] },
  ssr: false,
  validateSearch: Schema.toStandardSchemaV1(NoteSearchSchema),
});

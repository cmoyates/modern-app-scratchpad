// Notes as a TanStack DB collection: local queries, optimistic writes, and
// live updates from every other client. Client-only (routes using it set
// `ssr: false`); creating it is inert until a subscriber starts the sync.
import type { Note } from "@repo/domain/notes";
import { createCollection } from "@tanstack/react-db";

import { createNote, deleteNote, updateNote } from "../server/notes.functions";
import type { NotesSyncRun } from "./notes-sync";
import { startNotesSyncRun } from "./notes-sync";

let activeSyncRun: NotesSyncRun | undefined;

// Without a running sync there's nothing to wait for: the next run's
// snapshot already includes the write.
const waitForSeq = (seq: number) =>
  activeSyncRun?.waitForSeq(seq) ?? Promise.resolve();

const waitForAll = async (writes: Promise<{ readonly seq: number }>[]) => {
  const results = await Promise.all(writes);
  await waitForSeq(Math.max(0, ...results.map((result) => result.seq)));
};

export const notesCollection = createCollection({
  getKey: (note: Note) => note.id,
  id: "notes",
  // Each handler resolves only once the write has synced back, so the
  // optimistic row is replaced by the server's without a gap. A rejected
  // server call rolls the optimistic change back.
  onDelete: ({ transaction }) =>
    waitForAll(
      transaction.mutations.map(({ key }) => deleteNote({ data: { id: key } }))
    ),
  onInsert: ({ transaction }) =>
    waitForAll(
      transaction.mutations.map(({ modified }) =>
        createNote({ data: { id: modified.id, title: modified.title } })
      )
    ),
  onUpdate: ({ transaction }) =>
    waitForAll(
      transaction.mutations.map(({ changes, key }) =>
        updateNote({
          data: { done: changes.done, id: key, title: changes.title },
        })
      )
    ),
  sync: {
    rowUpdateMode: "full",
    sync: (params) => {
      const run = startNotesSyncRun(params);
      activeSyncRun = run;
      return () => {
        run.stop();
        if (activeSyncRun === run) {
          activeSyncRun = undefined;
        }
      };
    },
  },
});

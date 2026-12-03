// Server-only: `.server.ts` suffix opts this file into Start's import protection,
// so it can never end up in the client bundle.
import { NotesRepo } from "@repo/db"
import type { Effect } from "effect"
import { Layer, ManagedRuntime } from "effect"

const memoMap = Layer.makeMemoMapUnsafe()

const notesRuntime = ManagedRuntime.make(NotesRepo.layerMemory, { memoMap })

export const runWithNotes = <A, E>(
  useRepo: (repo: NotesRepo["Service"]) => Effect.Effect<A, E>
): Promise<A> => notesRuntime.runPromise(NotesRepo.use(useRepo))

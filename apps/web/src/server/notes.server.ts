// Server-only: `.server.ts` suffix opts this file into Start's import protection,
// so it can never end up in the client bundle.
import * as D1Client from "@effect/sql-d1/D1Client";
import { NotesRepo } from "@repo/db";
import { Effect, Layer, ManagedRuntime } from "effect";

import { env } from "./env.server";

// The D1 binding is read when the layer is first built (inside a request),
// never at module scope.
const SqlLive = Layer.unwrap(Effect.sync(() => D1Client.layer({ db: env.DB })));

const notesRuntime = ManagedRuntime.make(
  NotesRepo.layer.pipe(Layer.provide(SqlLive)),
  { memoMap: Layer.makeMemoMapUnsafe() }
);

export const runWithNotes = <A, Err>(
  program: (repo: NotesRepo["Service"]) => Effect.Effect<A, Err>
): Promise<A> =>
  notesRuntime.runPromise(
    Effect.gen(function* withNotesRepo() {
      const repo = yield* NotesRepo;
      return yield* program(repo);
    })
  );

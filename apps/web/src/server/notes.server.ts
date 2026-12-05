// Server-only. Runs a notes server function (`notes.functions.ts`) as one
// unit of work: its own span and wide event (`notes.server_fn`), and error
// reporting (there is no RPC boundary to do it). Retired with notes sync
// (#33).
import { NotesRepo } from "@repo/db";
import { withWideEvent } from "@repo/observability/wide-event";
import { Effect } from "effect";

import { runWithLiveServices } from "./live-services.server";

export const runWithNotes = async <A, Err>(
  name: string,
  program: (repo: NotesRepo["Service"]) => Effect.Effect<A, Err>
) =>
  await runWithLiveServices(
    Effect.gen(function* withNotesRepo() {
      const repo = yield* NotesRepo;

      return yield* program(repo);
    }).pipe(
      withWideEvent("notes.server_fn", {
        fields: { "server_fn.name": name },
      }),
      Effect.withErrorReporting,
      Effect.withSpan(name)
    )
  );

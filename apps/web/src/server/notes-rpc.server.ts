// Implements the `NotesRpc` contract over `NotesRepo` and serves it as a web
// handler. Takes its services as a layer, so the route supplies the live ones
// (D1, the Sync Worker) and tests supply SQLite and a recording notifier.
import { NotesRpc, notesRpcPath } from "@repo/contracts/notes-rpc";
import { NotesRepo } from "@repo/db";
import type { NotesRepoError } from "@repo/db";
import { NotesUnavailableError } from "@repo/domain/errors/notes-unavailable-error";
import { Cause, Effect, ErrorReporter, Exit, Layer, Option } from "effect";
import { HttpRouter } from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";

import { SyncNotifier } from "./sync-notifier";

// The cause is logged and reported to error tracking here, and never sent:
// clients only learn to retry.
const toUnavailable = (error: NotesRepoError) =>
  Effect.logError("Notes store failed", error.cause).pipe(
    Effect.andThen(ErrorReporter.report(Cause.fail(error))),
    Effect.andThen(
      Effect.fail(
        new NotesUnavailableError({
          message: "Notes are unavailable, try again",
        })
      )
    )
  );

// One outcome line per call, logged inside the call's span so it carries the
// trace id. Expected failures (`NoteNotFoundError`) are outcomes, not errors.
interface TaggedError {
  readonly _tag: string;
}

const outcomeOf = <A, E extends TaggedError>(exit: Exit.Exit<A, E>) => {
  if (Exit.isSuccess(exit)) {
    return { outcome: "success" };
  }

  return Option.match(Exit.findErrorOption(exit), {
    onNone: () => ({ outcome: "defect" }),
    onSome: (error) => ({ "error.type": error._tag, outcome: "failure" }),
  });
};

const withOutcomeLog =
  (procedure: string) =>
  <A, E extends TaggedError>(handler: Effect.Effect<A, E>) =>
    handler.pipe(
      Effect.onExit((exit) =>
        Effect.logInfo("notes.rpc").pipe(
          Effect.annotateLogs({ procedure, ...outcomeOf(exit) })
        )
      )
    );

const NotesRpcHandlers = NotesRpc.toLayer(
  Effect.gen(function* makeNotesRpcHandlers() {
    const repo = yield* NotesRepo;
    const notifier = yield* SyncNotifier;

    const notifyAfter = <A extends { readonly seq: number }, E>(
      write: Effect.Effect<A, E>
    ) => write.pipe(Effect.tap(({ seq }) => notifier.notify(seq)));

    return NotesRpc.of({
      changesSince: (input) =>
        repo
          .changesSince(input)
          .pipe(
            Effect.catchTag("NotesRepoError", toUnavailable),
            withOutcomeLog("changesSince")
          ),
      create: (input) =>
        notifyAfter(repo.create(input)).pipe(
          Effect.catchTag("NotesRepoError", toUnavailable),
          withOutcomeLog("create")
        ),
      remove: (input) =>
        notifyAfter(repo.remove(input)).pipe(
          Effect.catchTag("NotesRepoError", toUnavailable),
          withOutcomeLog("remove")
        ),
      snapshot: () =>
        repo.snapshot.pipe(
          Effect.catchTag("NotesRepoError", toUnavailable),
          withOutcomeLog("snapshot")
        ),
      update: (input) =>
        notifyAfter(repo.update(input)).pipe(
          Effect.catchTag("NotesRepoError", toUnavailable),
          withOutcomeLog("update")
        ),
    });
  })
);

export const makeNotesRpcHandler = <E>(
  services: Layer.Layer<NotesRepo | SyncNotifier, E>,
  options?: { readonly memoMap?: Layer.MemoMap }
) =>
  HttpRouter.toWebHandler(
    RpcServer.layerHttp({
      group: NotesRpc,
      path: notesRpcPath,
      protocol: "http",
    }).pipe(
      Layer.provide(NotesRpcHandlers),
      Layer.provide([services, RpcSerialization.layerJson])
    ),
    { disableLogger: true, memoMap: options?.memoMap }
  );

// Implements the `NotesRpc` contract over `NotesRepo` and serves it as a web
// handler. Takes its services as a layer, so the route supplies the live ones
// (D1, the Sync Worker) and tests supply SQLite and a recording notifier.
import { NotesRpc, notesRpcPath } from "@repo/contracts/notes-rpc";
import { NotesRepo } from "@repo/db";
import type { NotesRepoError } from "@repo/db";
import { NotesUnavailableError } from "@repo/domain/errors/notes-unavailable-error";
import {
  annotateWideEvent,
  withWideEvent,
} from "@repo/observability/wide-event";
import type { WideEventFields } from "@repo/observability/wide-event";
import { Cause, Effect, ErrorReporter, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";

import { SyncNotifier } from "./sync-notifier";

// The cause goes on the call's wide event and to error tracking, and is never
// sent: clients only learn to retry.
const toUnavailable = (error: NotesRepoError) =>
  Effect.gen(function* reportStoreFailure() {
    const [cause] = Cause.prettyErrors(Cause.fail(error.cause));

    yield* annotateWideEvent({
      "error.cause.message": cause?.message,
      "error.cause.type": cause?.name,
    });
    yield* ErrorReporter.report(Cause.fail(error));

    return yield* new NotesUnavailableError({
      message: "Notes are unavailable, try again",
    });
  });

// One wide event per call (`notes.rpc`), emitted inside the call's span so it
// carries the trace id. A stale id (`NoteNotFoundError`) is an outcome, not an
// error. Note content (titles) stays out: ids, flags and counts only.
const asRpcCall =
  (method: string, fields?: WideEventFields) =>
  <A, E, R>(handler: Effect.Effect<A, E, R>) =>
    handler.pipe(
      withWideEvent("notes.rpc", {
        expectedErrors: ["NoteNotFoundError"],
        fields: { "rpc.method": method, ...fields },
      })
    );

const NotesRpcHandlers = NotesRpc.toLayer(
  Effect.gen(function* makeNotesRpcHandlers() {
    const repo = yield* NotesRepo;
    const notifier = yield* SyncNotifier;

    const notifyAfter = <A extends { readonly seq: number }, E>(
      write: Effect.Effect<A, E>
    ) =>
      write.pipe(
        Effect.tap(({ seq }) =>
          annotateWideEvent({ "sync.seq": seq }).pipe(
            Effect.andThen(notifier.notify(seq))
          )
        )
      );

    return NotesRpc.of({
      changesSince: (input) =>
        repo.changesSince(input).pipe(
          Effect.tap(({ changes, upTo }) =>
            annotateWideEvent({
              "sync.changes": changes.length,
              "sync.deletes": changes.filter(({ note }) => note === null)
                .length,
              "sync.up_to": upTo,
            })
          ),
          Effect.catchTag("NotesRepoError", toUnavailable),
          asRpcCall("changesSince", { "sync.after": input.after })
        ),
      create: (input) =>
        notifyAfter(repo.create(input)).pipe(
          Effect.catchTag("NotesRepoError", toUnavailable),
          asRpcCall("create", { "note.id": input.id })
        ),
      remove: (input) =>
        notifyAfter(repo.remove(input)).pipe(
          Effect.catchTag("NotesRepoError", toUnavailable),
          asRpcCall("remove", { "note.id": input.id })
        ),
      snapshot: () =>
        repo.snapshot.pipe(
          Effect.tap(({ notes, upTo }) =>
            annotateWideEvent({
              "notes.count": notes.length,
              "sync.up_to": upTo,
            })
          ),
          Effect.catchTag("NotesRepoError", toUnavailable),
          asRpcCall("snapshot")
        ),
      update: (input) =>
        notifyAfter(repo.update(input)).pipe(
          Effect.catchTag("NotesRepoError", toUnavailable),
          asRpcCall("update", {
            "note.done": input.done,
            "note.id": input.id,
            "update.title": input.title !== undefined,
          })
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

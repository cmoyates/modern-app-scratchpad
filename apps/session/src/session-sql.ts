// The synchronous SQLite a session runs on: its Durable Object's storage in
// production (`session-room.ts`), a test-only object's in tests (`testing.ts`).
//
// Synchronous on purpose. A command's check, decide, append and evolve run as
// one `Effect.sync`, so nothing (another role's message, an alarm) can
// interleave between reading the state and committing the events. Alchemy's
// Effect wrapper over DO SQL (`state.storage.sql.exec`) returns an Effect per
// statement, which would put yield points inside that critical section, and
// there is no Effect `SqlClient` for DO storage. So this is a narrow port over
// the native synchronous API instead.
import type * as cf from "@cloudflare/workers-types";
import { Context, Layer } from "effect";

// Matches the DO runtime's `SqlStorageValue`; the session stores no blobs.
type SqlValue = string | number | null | ArrayBuffer;

type SqlRow = Readonly<Record<string, SqlValue>>;

export class SessionSql extends Context.Service<
  SessionSql,
  {
    readonly exec: (
      query: string,
      ...bindings: readonly SqlValue[]
    ) => readonly SqlRow[];
    // Runs `work` atomically: all of its writes commit, or none do.
    readonly transaction: <A>(work: () => A) => A;
  }
>()("@repo/session/SessionSql") {
  // Over a Durable Object's own SQLite storage, through the native API.
  // Typed from the module (as `session-room.ts` does), so the stack's Node
  // typecheck (root tsconfig) sees it too.
  static readonly layerStorage = (storage: cf.DurableObjectStorage) =>
    Layer.succeed(
      SessionSql,
      SessionSql.of({
        exec: (query, ...bindings) =>
          storage.sql.exec(query, ...bindings).toArray(),
        transaction: (work) => storage.transactionSync(work),
      })
    );
}

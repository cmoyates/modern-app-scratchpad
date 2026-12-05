import * as D1Client from "@effect/sql-d1/D1Client";
import { Context, Effect, Layer } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";
import type * as Statement from "effect/sql/Statement";

// Statements that commit together or not at all. Hand-rolled because the
// generic `SqlClient` has no batch: D1 has no transactions (its client dies
// on `withTransaction`), only `D1Client.batch`, and SQLite has transactions
// but no batch. `layerD1` on D1 (the Session Worker), `layerTransaction` on
// SQLite (tests).
export class AtomicWrites extends Context.Service<
  AtomicWrites,
  {
    readonly run: (
      statements: readonly Statement.Statement<unknown>[]
    ) => Effect.Effect<void, SqlError>;
  }
>()("@repo/db/AtomicWrites") {
  // One `D1Client.batch`: D1 runs it as one transaction.
  static readonly layerD1 = Layer.effect(
    AtomicWrites,
    Effect.gen(function* makeD1Writes() {
      const d1 = yield* D1Client.D1Client;

      return AtomicWrites.of({
        run: (statements) => d1.batch(statements).pipe(Effect.asVoid),
      });
    })
  );

  // One SQL transaction, statements in order: SQLite (tests).
  static readonly layerTransaction = Layer.effect(
    AtomicWrites,
    Effect.gen(function* makeTransactionWrites() {
      const sql = yield* SqlClient.SqlClient;

      return AtomicWrites.of({
        run: (statements) =>
          sql.withTransaction(
            Effect.forEach(statements, (statement) => statement, {
              concurrency: 1,
              discard: true,
            })
          ),
      });
    })
  );
}

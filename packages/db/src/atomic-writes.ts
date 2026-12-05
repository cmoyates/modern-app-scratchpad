import * as D1Client from "@effect/sql-d1/D1Client";
import { Context, Effect, Layer } from "effect";
import type { SqlError } from "effect/sql/SqlError";
import type * as Statement from "effect/sql/Statement";

// Statements that commit together or not at all. Hand-rolled because the
// generic `SqlClient` has no batch, and D1 has no transactions (its client
// dies on `withTransaction`), only `D1Client.batch`.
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
}

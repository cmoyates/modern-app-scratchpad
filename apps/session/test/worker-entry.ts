// Test entry for the Workers Vitest pool (#53 spike). Mirrors the entry Alchemy
// generates when it bundles an Effect-native Worker
// (`makeEffectVirtualEntry`, `@alchemy.run/cloudflare/src/Workers/Sources/Rolldown.ts`):
// the pool can't run `session.ts` directly, because its default export is an
// Alchemy class, not a module of Worker handlers.
import {
  makeDurableObjectBridge,
  makeWorkerBridge,
  withSqlMigrations,
} from "@alchemy.run/cloudflare/Bridge";
import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";

import entrypoint from "../src/session";

declare const __SESSION_SQL_MIGRATIONS__: Parameters<
  typeof withSqlMigrations
>[1];

const meta = {
  // SAFETY: Alchemy's generated entry passes this same value to the bridges
  // (untyped there); their declared `entrypoint` type is an `Effect`, while
  // `withSqlMigrations` returns a `Layer`. The tests pass with it.
  // oxlint-disable-next-line anti-slop/no-chained-type-assertions, typescript/no-unsafe-assignment, typescript/no-unsafe-type-assertion -- Alchemy's declared types disagree with its own generated entry
  entrypoint: withSqlMigrations(
    entrypoint,
    __SESSION_SQL_MIGRATIONS__
  ) as unknown as Parameters<typeof makeWorkerBridge>[1]["entrypoint"],
  stack: { name: "ModernAppScratchpad", stage: "test" },
};

export default makeWorkerBridge(WorkerEntrypoint, meta);

// oxlint-disable-next-line typescript/no-unsafe-assignment -- Alchemy's bridges are untyped (any), as in its own generated entry
const DurableObjectBridge = makeDurableObjectBridge(DurableObject, meta);

// oxlint-disable-next-line typescript/no-unsafe-assignment -- Alchemy's bridges are untyped (any), as in its own generated entry
const SessionRoomBridge = DurableObjectBridge("SessionRoom");

// The pool only forwards RPC to names on the exported class's prototype;
// Alchemy's bridge resolves them through a `Proxy` on the instance instead.
// This constructor returns the bridge instance unchanged, and its `prototype`
// (used only for the pool's check) answers "has" for every name.
// oxlint-disable-next-line typescript/no-unsafe-assignment, typescript/no-unsafe-member-access -- Alchemy's bridges are untyped (any), as in its own generated entry
const advertisesEveryRpcName = new Proxy(SessionRoomBridge.prototype, {
  has: () => true,
});

export const SessionRoom = function SessionRoom(
  ...args: ConstructorParameters<typeof SessionRoomBridge>
) {
  // oxlint-disable-next-line typescript/no-unsafe-call, typescript/no-unsafe-return -- Alchemy's bridges are untyped (any), as in its own generated entry
  return new SessionRoomBridge(...args);
};

// oxlint-disable-next-line typescript/no-unsafe-assignment -- Alchemy's bridges are untyped (any), as in its own generated entry
SessionRoom.prototype = advertisesEveryRpcName;

declare const __SESSION_MIGRATION_SQL__: readonly string[];

// Test-only: a bare SQLite object with the session's migrations applied, for
// the unit tests' `SessionSql` (`src/testing.ts`). Not part of the Worker.
export class TestSessionStorage extends DurableObject {
  constructor(state: DurableObjectState, env: Cloudflare.Env) {
    super(state, env);

    for (const migration of __SESSION_MIGRATION_SQL__) {
      state.storage.sql.exec(migration);
    }
  }
}

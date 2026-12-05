// Test entry for the unit tests' project (`vitest.config.ts`): only a bare
// SQLite object with the session's migrations applied, for `SessionSql` in
// `src/testing.ts`. Not the Worker: importing `session.ts` here would break
// the pool once a worker runs a second file.
import { DurableObject } from "cloudflare:workers";

declare const __SESSION_MIGRATION_SQL__: readonly string[];

export class TestSessionStorage extends DurableObject {
  constructor(state: DurableObjectState, env: Cloudflare.Env) {
    super(state, env);

    for (const migration of __SESSION_MIGRATION_SQL__) {
      state.storage.sql.exec(migration);
    }
  }
}

// The pool needs a default export to call; nothing calls this one.
export default {
  fetch: () => new Response(null, { status: 404 }),
};

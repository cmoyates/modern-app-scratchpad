// Each test starts on a fresh D1 and fresh objects: the pool keeps storage
// from test to test.
import { resetTestDatabase } from "@repo/db/testing";
import { env } from "cloudflare:workers";
import { beforeEach } from "vitest";

beforeEach(async () => {
  await resetTestDatabase(env.Database, env.TEST_MIGRATIONS);
});

// Each test starts on a fresh D1: the pool keeps rows from test to test.
import { env } from "cloudflare:workers";
import { beforeEach } from "vitest";

import { resetTestDatabase } from "../src/testing";

beforeEach(async () => {
  await resetTestDatabase(env.DB, env.TEST_MIGRATIONS);
});

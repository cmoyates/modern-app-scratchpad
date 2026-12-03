import type { HealthStatus } from "@repo/contracts";

// DB client and queries live here.
export const checkDatabaseHealth = (): HealthStatus => ({ status: "ok" });

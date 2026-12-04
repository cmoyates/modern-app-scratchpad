// Infrastructure definition (deploy time only). Holds Better Auth's tables
// (user, session, account, verification), kept apart from the notes database.
// No `migrations` folder: `@alchemy.run/better-auth` migrates it on deploy.
import * as Cloudflare from "@alchemy.run/cloudflare";

export const AuthDatabase = Cloudflare.D1.Database("AuthDatabase");

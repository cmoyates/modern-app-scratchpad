// Better Auth options, built while the Worker initializes: Alchemy binds the
// `Config` values read here at deploy and serves them back at runtime.
import { Config, Effect, Option, Redacted } from "effect";

// Mounted by the Website at the same path (`/api/auth/$`), so the browser
// sees one origin and the session cookie stays first-party.
export const authBasePath = "/api/auth";

const optionalSetting = (name: string) =>
  Config.option(Config.String(name)).pipe(
    Effect.orDie,
    Effect.map(Option.filter((value) => value.trim().length > 0))
  );

const optionalSecret = (name: string) =>
  Config.option(Config.Redacted(name)).pipe(
    Effect.orDie,
    Effect.map(
      Option.filter((value) => Redacted.value(value).trim().length > 0)
    )
  );

// GitHub sign-in turns on only when both credentials are in the root `.env`,
// so fresh clones and CI deploy with email + password alone.
const githubProvider = Effect.gen(function* readGithubProvider() {
  const clientId = yield* optionalSetting("GITHUB_CLIENT_ID");
  const clientSecret = yield* optionalSecret("GITHUB_CLIENT_SECRET");

  return Option.all({ clientId, clientSecret }).pipe(
    Option.map((credentials) => ({
      github: {
        clientId: credentials.clientId,
        clientSecret: Redacted.value(credentials.clientSecret),
      },
    }))
  );
});

export const authOptions = Effect.gen(function* makeAuthOptions() {
  const socialProviders = yield* githubProvider;

  return {
    basePath: authBasePath,
    emailAndPassword: { enabled: true },
    socialProviders: Option.getOrUndefined(socialProviders),
    telemetry: { enabled: false },
  };
});

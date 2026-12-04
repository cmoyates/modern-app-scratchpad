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

// Google sign-in turns on only when both credentials are in the root `.env`,
// so fresh clones and CI deploy with email + password alone.
const googleProvider = Effect.gen(function* readGoogleProvider() {
  const clientId = yield* optionalSetting("GOOGLE_CLIENT_ID");
  const clientSecret = yield* optionalSecret("GOOGLE_CLIENT_SECRET");

  return Option.all({ clientId, clientSecret }).pipe(
    Option.map((credentials) => ({
      google: {
        clientId: credentials.clientId,
        clientSecret: Redacted.value(credentials.clientSecret),
        // Let people with several Google accounts pick one every time.
        prompt: "select_account" as const,
      },
    }))
  );
});

export const authOptions = Effect.gen(function* makeAuthOptions() {
  const socialProviders = yield* googleProvider;

  return {
    basePath: authBasePath,
    emailAndPassword: { enabled: true },
    socialProviders: Option.getOrUndefined(socialProviders),
    telemetry: { enabled: false },
  };
});

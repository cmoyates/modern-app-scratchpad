import { Schema } from "effect";

// Who is signed in: what the app reads from a Better Auth session. Better
// Auth sends more fields; decoding keeps only these.
export const SignedInUserSchema = Schema.Struct({
  email: Schema.String,
  id: Schema.String,
  image: Schema.NullishOr(Schema.String),
  name: Schema.String,
});

export type SignedInUser = typeof SignedInUserSchema.Type;

// Better Auth's `get-session` answer: `null` when nobody is signed in.
export const AuthSessionSchema = Schema.NullOr(
  Schema.Struct({ user: SignedInUserSchema })
);

export type AuthSession = typeof AuthSessionSchema.Type;

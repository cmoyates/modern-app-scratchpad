import { Schema } from "effect";

// The signed-in assessor's user id, as the scope of everything they own
// (subjects, attempts). Branded so an owner id and a record id can't be
// swapped: a repo takes `OwnerId` where it takes an owner, and a plain string
// (a record id from a payload) doesn't fit there. Type-only: on the wire and
// in D1 it is the same string.
export const OwnerIdSchema = Schema.String.pipe(Schema.brand("OwnerId"));

export type OwnerId = typeof OwnerIdSchema.Type;

// Who is signed in: what the app reads from a Better Auth session. Better
// Auth sends more fields; decoding keeps only these.
const SignedInUserSchema = Schema.Struct({
  email: Schema.String,
  id: OwnerIdSchema,
  image: Schema.NullishOr(Schema.String),
  name: Schema.String,
});

export type SignedInUser = typeof SignedInUserSchema.Type;

// Better Auth's `get-session` answer: `null` when nobody is signed in.
export const AuthSessionSchema = Schema.NullOr(
  Schema.Struct({ user: SignedInUserSchema })
);

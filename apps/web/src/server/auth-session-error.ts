import { taggedErrorClass } from "@repo/domain/errors/tagged-error-class";
import { Schema } from "effect";

// The Auth Worker couldn't answer. Internal (carries the cause): answer
// clients with a 503, never this error.
export class AuthSessionError extends taggedErrorClass<
  AuthSessionError,
  { readonly brand: unique symbol }
>()("AuthSessionError", { cause: Schema.Defect() }) {}

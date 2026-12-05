import { taggedErrorClass } from "@repo/domain/errors/tagged-error-class";
import { Schema } from "effect";

// The Session Worker didn't answer a Join (unreachable or too slow). Reported
// with its cause, which never holds the invitation (the Website never reads
// the body); the guest only learns to retry.
export class SessionJoinError extends taggedErrorClass<
  SessionJoinError,
  { readonly brand: unique symbol }
>()("SessionJoinError", { cause: Schema.Defect() }) {
  override readonly message = "Join forward failed";
}

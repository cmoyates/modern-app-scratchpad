import { taggedErrorClass } from "@repo/domain/errors/tagged-error-class";
import { Schema } from "effect";

// The Session Worker couldn't start or re-enter a session. Reported with its
// cause; the assessor only learns to retry (`AttemptsUnavailableError`).
export class SessionControlError extends taggedErrorClass<
  SessionControlError,
  { readonly brand: unique symbol }
>()("SessionControlError", { cause: Schema.Defect() }) {
  override readonly message = "Session control call failed";
}

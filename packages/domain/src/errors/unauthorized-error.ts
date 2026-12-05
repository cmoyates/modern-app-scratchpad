import { ErrorReporter } from "effect";

import { taggedErrorClass } from "./tagged-error-class";

// Nobody is signed in (or the session expired). Clients send the assessor to
// sign in.
export class UnauthorizedError extends taggedErrorClass<
  UnauthorizedError,
  { readonly brand: unique symbol }
>()("UnauthorizedError", {}) {
  // An expected outcome, not a fault: error tracking skips it.
  readonly [ErrorReporter.ignore] = true;

  // fallow-ignore-next-line unused-class-member -- read by the Error machinery, not by our code
  override readonly message = "Sign in required";
}

import { ErrorReporter } from "effect";

import { taggedErrorClass } from "./tagged-error-class";

// The sign-in service couldn't answer, so nobody can be identified right now.
// The RPC equivalent of `/api/me`'s 503: clients retry.
export class AuthUnavailableError extends taggedErrorClass<
  AuthUnavailableError,
  { readonly brand: unique symbol }
>()("AuthUnavailableError", {}) {
  // The server reports the underlying failure, with its cause, where it maps
  // it to this error; reporting this cause-less copy too would double count.
  readonly [ErrorReporter.ignore] = true;

  // Read by the Error machinery, not by our code.
  // fallow-ignore-next-line unused-class-member
  override readonly message = "Sign-in is unavailable, try again";
}

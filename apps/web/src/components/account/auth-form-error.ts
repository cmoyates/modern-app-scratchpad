// A Better Auth client error, placed on the field it's about: account and
// email problems under the email, everything else under the password.
export interface AuthFormError {
  readonly field: "email" | "password";
  readonly message: string;
}

interface BetterAuthClientError {
  readonly code?: string;
  readonly message?: string;
}

const emailErrorCode = /EMAIL|USER/u;

export const toAuthFormError = (
  error: BetterAuthClientError,
  fallback: string
) => {
  const formError: AuthFormError = {
    field: emailErrorCode.test(error.code ?? "") ? "email" : "password",
    message: error.message ?? fallback,
  };

  return formError;
};

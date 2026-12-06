import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import type { SubmitEvent } from "react";

import { Button } from "../../design-system/components/button";
import {
  FieldGroup,
  FieldLegend,
  FieldSet,
} from "../../design-system/components/field";
import { getAuthClient } from "../../lib/auth-client";
import { announceSessionChange } from "../../lib/current-user";
import { AuthField } from "./auth-field";
import { toAuthFormError } from "./auth-form-error";
import type { AuthFormError } from "./auth-form-error";
import { formText } from "./form-text";

export const SignInForm = ({ redirect }: { readonly redirect: string }) => {
  const router = useRouter();
  const [serverError, setServerError] = useState<AuthFormError>();

  const signIn = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);

    const { error } = await getAuthClient().signIn.email({
      email: formText(form, "email"),
      password: formText(form, "password"),
    });

    if (error) {
      setServerError(toAuthFormError(error, "Couldn't sign in. Try again."));

      return;
    }

    announceSessionChange();
    router.history.push(redirect);
  };

  const errorOn = (field: AuthFormError["field"]) =>
    serverError?.field === field ? serverError.message : undefined;

  const clearServerError = () => {
    setServerError(undefined);
  };

  return (
    <form
      className="my-6 max-w-sm"
      onSubmit={(event) => {
        void signIn(event);
      }}
    >
      <FieldSet>
        <FieldLegend>Sign in</FieldLegend>
        <FieldGroup>
          <AuthField
            name="email"
            label="Email"
            type="email"
            autoComplete="email"
            serverError={errorOn("email")}
            onEdit={clearServerError}
          />
          <AuthField
            name="password"
            label="Password"
            type="password"
            autoComplete="current-password"
            serverError={errorOn("password")}
            onEdit={clearServerError}
          />
          <Button type="submit">Sign in</Button>
        </FieldGroup>
      </FieldSet>
    </form>
  );
};

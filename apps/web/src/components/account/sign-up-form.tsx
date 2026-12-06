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

// Better Auth's default minimum.
const minimumPasswordLength = 8;

export const SignUpForm = ({ redirect }: { readonly redirect: string }) => {
  const router = useRouter();
  const [serverError, setServerError] = useState<AuthFormError>();

  const signUp = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);

    const { error } = await getAuthClient().signUp.email({
      email: formText(form, "email"),
      name: formText(form, "name"),
      password: formText(form, "password"),
    });

    if (error) {
      setServerError(
        toAuthFormError(error, "Couldn't create the account. Try again.")
      );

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
        void signUp(event);
      }}
    >
      <FieldSet>
        <FieldLegend>Create an account</FieldLegend>
        <FieldGroup>
          <AuthField
            name="name"
            label="Name"
            type="text"
            autoComplete="name"
            onEdit={clearServerError}
          />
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
            autoComplete="new-password"
            description={`At least ${minimumPasswordLength} characters.`}
            minLength={minimumPasswordLength}
            serverError={errorOn("password")}
            onEdit={clearServerError}
          />
          <Button type="submit">Create account</Button>
        </FieldGroup>
      </FieldSet>
    </form>
  );
};

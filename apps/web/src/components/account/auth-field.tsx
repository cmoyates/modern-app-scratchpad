import type { ComponentProps } from "react";

import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "../../design-system/components/field";
import { Input } from "../../design-system/components/input";

type InputProps = ComponentProps<typeof Input>;

interface AuthFieldProps {
  readonly name: string;
  readonly label: string;
  readonly type: InputProps["type"];
  readonly autoComplete: InputProps["autoComplete"];
  readonly description?: string;
  readonly minLength?: number;
  // From the server; cleared by `onEdit` once the user changes the value.
  readonly serverError?: string;
  readonly onEdit: () => void;
}

// One required account form field: the browser's own validation, plus the
// server's answer when it's about this field.
export const AuthField = ({
  name,
  label,
  type,
  autoComplete,
  description,
  minLength,
  serverError,
  onEdit,
}: AuthFieldProps) => (
  <Field name={name} invalid={serverError === undefined ? undefined : true}>
    <FieldLabel>{label}</FieldLabel>
    <Input
      type={type}
      autoComplete={autoComplete}
      minLength={minLength}
      required
      onValueChange={onEdit}
    />
    {description === undefined ? null : (
      <FieldDescription>{description}</FieldDescription>
    )}
    <FieldError />
    {serverError === undefined ? null : (
      <FieldError match>{serverError}</FieldError>
    )}
  </Field>
);

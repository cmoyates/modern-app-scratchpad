import { useId } from "react";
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
}: AuthFieldProps) => {
  const inputId = useId();
  const descriptionId = `${inputId}-description`;
  const errorId = `${inputId}-error`;
  const invalid = serverError !== undefined;

  const describedBy = [
    description === undefined ? undefined : descriptionId,
    invalid ? errorId : undefined,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <Field data-invalid={invalid}>
      <FieldLabel htmlFor={inputId}>{label}</FieldLabel>
      <Input
        id={inputId}
        name={name}
        type={type}
        autoComplete={autoComplete}
        minLength={minLength}
        required
        aria-invalid={invalid}
        aria-describedby={describedBy || undefined}
        onValueChange={onEdit}
      />
      {description === undefined ? null : (
        <FieldDescription id={descriptionId}>{description}</FieldDescription>
      )}
      {invalid ? <FieldError id={errorId}>{serverError}</FieldError> : null}
    </Field>
  );
};

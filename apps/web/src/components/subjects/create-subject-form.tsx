import { useAtomSet } from "@effect/atom-react";
import { Cause, Exit, Option } from "effect";
import { useId, useState } from "react";
import type { SubmitEvent } from "react";

import { Button } from "../../design-system/components/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "../../design-system/components/field";
import { Input } from "../../design-system/components/input";
import { createSubjectAtom, subjectsKey } from "../../lib/subjects";
import { createFailureMessage, readCreateForm } from "../../lib/subjects-view";
import type { CreateFormErrors } from "../../lib/subjects-view";
import { formText } from "../account/form-text";

interface SubjectFieldProps {
  readonly name: string;
  readonly label: string;
  readonly description?: string;
  readonly required?: boolean;
  readonly autoComplete: string;
  // Why the server's rules refused this field; cleared once the value changes.
  readonly error?: string;
  readonly onEdit: () => void;
}

const SubjectField = ({
  autoComplete,
  description,
  error,
  label,
  name,
  onEdit,
  required,
}: SubjectFieldProps) => {
  const inputId = useId();
  const descriptionId = `${inputId}-description`;
  const errorId = `${inputId}-error`;
  const invalid = error !== undefined;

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
        autoComplete={autoComplete}
        required={required}
        aria-invalid={invalid}
        aria-describedby={describedBy || undefined}
        onValueChange={onEdit}
      />
      {description === undefined ? null : (
        <FieldDescription id={descriptionId}>{description}</FieldDescription>
      )}
      {invalid ? <FieldError id={errorId}>{error}</FieldError> : null}
    </Field>
  );
};

// A new subject: a required name and an optional reference. The list reloads
// itself (the write carries `subjectsKey`), so nothing is passed back.
export const CreateSubjectForm = () => {
  const create = useAtomSet(createSubjectAtom, { mode: "promiseExit" });
  const [errors, setErrors] = useState<CreateFormErrors>({});
  const [failure, setFailure] = useState<string>();
  const [isSaving, setIsSaving] = useState(false);

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);

    const reading = readCreateForm({
      displayName: formText(data, "displayName"),
      reference: formText(data, "reference"),
    });

    setFailure(undefined);

    if (reading._tag === "Invalid") {
      setErrors(reading.errors);

      return;
    }

    setErrors({});
    setIsSaving(true);

    const exit = await create({
      payload: reading.input,
      reactivityKeys: [subjectsKey],
    });

    setIsSaving(false);

    if (Exit.isSuccess(exit)) {
      form.reset();

      return;
    }

    const tag = Option.getOrUndefined(Cause.findErrorOption(exit.cause))?._tag;
    setFailure(createFailureMessage(tag));
  };

  const clearErrors = () => {
    setErrors({});
    setFailure(undefined);
  };

  return (
    <form
      className="my-6 max-w-sm"
      onSubmit={(event) => {
        void submit(event);
      }}
    >
      <FieldSet>
        <FieldLegend>New subject</FieldLegend>
        <FieldGroup>
          <SubjectField
            autoComplete="off"
            error={errors.displayName}
            label="Name"
            name="displayName"
            onEdit={clearErrors}
            required
          />
          <SubjectField
            autoComplete="off"
            description="Your own code for them, such as a case number."
            error={errors.reference}
            label="Reference"
            name="reference"
            onEdit={clearErrors}
          />
          {failure === undefined ? null : (
            <p className="text-destructive text-sm" role="alert">
              {failure}
            </p>
          )}
          <Button disabled={isSaving} type="submit">
            Add subject
          </Button>
        </FieldGroup>
      </FieldSet>
    </form>
  );
};

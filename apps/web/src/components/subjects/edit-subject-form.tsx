import { useAtomSet } from "@effect/atom-react";
import type { Subject } from "@repo/domain/subjects";
import { Cause, Exit, Option } from "effect";
import { useState } from "react";
import type { SubmitEvent } from "react";

import { Button } from "../../design-system/components/button";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "../../design-system/components/field";
import { Input } from "../../design-system/components/input";
import { updateSubjectAtom } from "../../lib/subject-detail";
import {
  changeFailureMessage,
  readEditForm,
} from "../../lib/subject-detail-view";
import { subjectsKey } from "../../lib/subjects";
import type { CreateFormErrors } from "../../lib/subjects-view";
import { formText } from "../account/form-text";

interface EditSubjectFormProps {
  readonly subject: Subject;
  readonly onDone: () => void;
}

// Edits the name and reference. The page reloads itself on success (the write
// carries `subjectsKey`), then `onDone` closes the form.
export const EditSubjectForm = ({ onDone, subject }: EditSubjectFormProps) => {
  const update = useAtomSet(updateSubjectAtom, { mode: "promiseExit" });
  const [errors, setErrors] = useState<CreateFormErrors>({});
  const [failure, setFailure] = useState<string>();
  const [isSaving, setIsSaving] = useState(false);

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);

    const reading = readEditForm(subject.id, {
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

    const exit = await update({
      payload: reading.input,
      reactivityKeys: [subjectsKey],
    });

    setIsSaving(false);

    if (Exit.isSuccess(exit)) {
      onDone();

      return;
    }

    const tag = Option.getOrUndefined(Cause.findErrorOption(exit.cause))?._tag;
    setFailure(changeFailureMessage(tag));
  };

  const clearErrors = () => {
    setErrors({});
    setFailure(undefined);
  };

  return (
    <form
      className="max-w-sm"
      onSubmit={(event) => {
        void submit(event);
      }}
    >
      <FieldSet>
        <FieldLegend>Edit subject</FieldLegend>
        <FieldGroup>
          <Field data-invalid={errors.displayName !== undefined}>
            <FieldLabel htmlFor="edit-subject-name">Name</FieldLabel>
            <Input
              aria-invalid={errors.displayName !== undefined}
              autoComplete="off"
              defaultValue={subject.displayName}
              id="edit-subject-name"
              name="displayName"
              onValueChange={clearErrors}
              required
            />
            {errors.displayName === undefined ? null : (
              <FieldError>{errors.displayName}</FieldError>
            )}
          </Field>
          <Field data-invalid={errors.reference !== undefined}>
            <FieldLabel htmlFor="edit-subject-reference">Reference</FieldLabel>
            <Input
              aria-invalid={errors.reference !== undefined}
              autoComplete="off"
              defaultValue={subject.reference ?? ""}
              id="edit-subject-reference"
              name="reference"
              onValueChange={clearErrors}
            />
            {errors.reference === undefined ? null : (
              <FieldError>{errors.reference}</FieldError>
            )}
          </Field>
          {failure === undefined ? null : (
            <p className="text-destructive text-sm" role="alert">
              {failure}
            </p>
          )}
          <div className="flex gap-2">
            <Button disabled={isSaving} type="submit">
              Save
            </Button>
            <Button onClick={onDone} type="button" variant="outline">
              Cancel
            </Button>
          </div>
        </FieldGroup>
      </FieldSet>
    </form>
  );
};

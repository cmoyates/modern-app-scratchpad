import type { ChangeEvent, ComponentProps, InvalidEvent } from "react";

import { useFieldContext } from "./field";

interface InputProps extends ComponentProps<"input"> {
  readonly onValueChange?: (value: string) => void;
}

const firstInvalidControl = (form: HTMLFormElement) =>
  form.querySelector("input:invalid, select:invalid, textarea:invalid");

// A native text input; inside a `Field` it wires to the label and errors.
export const Input = ({
  className,
  onChange,
  onInvalid,
  onValueChange,
  ...props
}: InputProps) => {
  const field = useFieldContext();

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    onChange?.(event);
    onValueChange?.(event.currentTarget.value);

    // Once a message shows, keep it current (or clear it) while typing.
    if (field?.validationMessage) {
      field.setValidationMessage(event.currentTarget.validationMessage);
    }
  };

  const handleInvalid = (event: InvalidEvent<HTMLInputElement>) => {
    onInvalid?.(event);

    if (!field) {
      return;
    }

    // The Field shows the message instead of the browser's bubble.
    event.preventDefault();
    const control = event.currentTarget;
    field.setValidationMessage(control.validationMessage);

    if (control.form && firstInvalidControl(control.form) === control) {
      control.focus();
    }
  };

  return (
    <input
      id={field?.controlId}
      name={field?.name}
      aria-describedby={
        field
          ? `${field.descriptionId} ${field.validationId} ${field.errorId}`
          : undefined
      }
      aria-invalid={field?.invalid ? true : undefined}
      {...props}
      data-ds="input"
      className={className}
      onChange={handleChange}
      onInvalid={handleInvalid}
    />
  );
};

import { createContext, useContext, useId, useMemo, useState } from "react";
import type { ComponentProps, ReactNode } from "react";

interface FieldContextValue {
  readonly name: string | undefined;
  readonly controlId: string;
  readonly descriptionId: string;
  readonly validationId: string;
  readonly errorId: string;
  readonly invalid: boolean;
  // The browser's message after a failed constraint check; "" when valid.
  readonly validationMessage: string;
  readonly setValidationMessage: (message: string) => void;
}

const FieldContext = createContext<FieldContextValue | null>(null);

// For controls (`Input`) to wire themselves to the surrounding `Field`.
export const useFieldContext = () => useContext(FieldContext);

interface FieldProps {
  // The control's form name.
  readonly name?: string;
  // Marks the control invalid, e.g. for a server error shown in a `FieldError`.
  readonly invalid?: boolean;
  readonly className?: string;
  readonly children: ReactNode;
}

// Connects one control (an `Input`) to its label, description and errors.
export const Field = ({ name, invalid, className, children }: FieldProps) => {
  const baseId = useId();
  const [validationMessage, setValidationMessage] = useState("");

  const context = useMemo(
    () => ({
      controlId: `${baseId}-control`,
      descriptionId: `${baseId}-description`,
      errorId: `${baseId}-error`,
      invalid: invalid === true || validationMessage !== "",
      name,
      setValidationMessage,
      validationId: `${baseId}-validation`,
      validationMessage,
    }),
    [baseId, invalid, name, validationMessage]
  );

  return (
    <FieldContext value={context}>
      <div
        data-ds="field"
        data-invalid={context.invalid ? "" : undefined}
        className={className}
      >
        {children}
      </div>
    </FieldContext>
  );
};

export const FieldLabel = (props: Omit<ComponentProps<"label">, "htmlFor">) => (
  // oxlint-disable-next-line jsx-a11y/label-has-associated-control -- htmlFor comes from the Field
  <label
    {...props}
    data-ds="field-label"
    htmlFor={useFieldContext()?.controlId}
  />
);

export const FieldDescription = (props: Omit<ComponentProps<"p">, "id">) => (
  <p
    {...props}
    data-ds="field-description"
    id={useFieldContext()?.descriptionId}
  />
);

// Empty: shows the browser's message once a constraint check fails.
// With children: always shows them (render it only when there's an error).
export const FieldError = ({
  className,
  children,
}: {
  readonly className?: string;
  readonly children?: ReactNode;
}) => {
  const field = useFieldContext();
  const isBrowserMessage = children === undefined;
  const message = isBrowserMessage ? field?.validationMessage : children;

  if (!message) {
    return null;
  }

  return (
    <p
      data-ds="field-error"
      id={isBrowserMessage ? field?.validationId : field?.errorId}
      className={className}
    >
      {message}
    </p>
  );
};

// Groups related fields under a legend (a form's title), stacked in a column.
export const FieldSet = (props: ComponentProps<"fieldset">) => (
  <fieldset {...props} data-ds="field-set" />
);

export const FieldLegend = (props: ComponentProps<"legend">) => (
  <legend {...props} data-ds="field-legend" />
);

// Stacks a field set's fields (and its submit button) with even spacing.
export const FieldGroup = (props: ComponentProps<"div">) => (
  <div {...props} data-ds="field-group" />
);

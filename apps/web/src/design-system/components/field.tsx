import {
  Field as FieldRoot,
  FieldDescription as FieldDescriptionRoot,
  FieldError as FieldErrorRoot,
  FieldGroup as FieldGroupRoot,
  FieldLabel as FieldLabelRoot,
  FieldLegend as FieldLegendRoot,
  FieldSet as FieldSetRoot,
} from "@ui-sdk/react/field";
import type { ComponentProps } from "react";

// Connects one control (an `Input`) to its label, description and errors.
export const Field = (props: ComponentProps<typeof FieldRoot>) => (
  <FieldRoot {...props} />
);

export const FieldLabel = (props: ComponentProps<typeof FieldLabelRoot>) => (
  <FieldLabelRoot {...props} />
);

export const FieldDescription = (
  props: ComponentProps<typeof FieldDescriptionRoot>
) => <FieldDescriptionRoot {...props} />;

// Empty shows the browser's message; `match` picks which failure it covers.
export const FieldError = (props: ComponentProps<typeof FieldErrorRoot>) => (
  <FieldErrorRoot {...props} />
);

// Groups related fields under a legend (a form's title), stacked in a column.
export const FieldSet = (props: ComponentProps<typeof FieldSetRoot>) => (
  <FieldSetRoot {...props} />
);

export const FieldLegend = (props: ComponentProps<typeof FieldLegendRoot>) => (
  <FieldLegendRoot {...props} />
);

// Stacks a field set's fields (and its submit button) with even spacing.
export const FieldGroup = (props: ComponentProps<typeof FieldGroupRoot>) => (
  <FieldGroupRoot {...props} />
);

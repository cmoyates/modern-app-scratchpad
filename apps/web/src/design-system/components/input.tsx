import { Input as InputRoot } from "@ui-sdk/react/input";
import type { ComponentProps } from "react";

// A native text input; inside a `Field` it wires to the label and errors.
export const Input = (props: ComponentProps<typeof InputRoot>) => (
  <InputRoot {...props} />
);

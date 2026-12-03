import { Button as ButtonRoot } from "@ui-sdk/react/button";
import type { ComponentProps } from "react";

export const Button = (props: ComponentProps<typeof ButtonRoot>) => (
  <ButtonRoot {...props} />
);

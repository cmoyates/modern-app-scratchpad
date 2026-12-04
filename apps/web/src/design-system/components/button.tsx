import { useState } from "react";
import type { ComponentProps, MouseEvent } from "react";

interface ButtonProps extends Omit<ComponentProps<"button">, "onClick"> {
  // Return a Promise to keep the button pending (disabled, busy) until it settles.
  readonly onClick?: (
    event: MouseEvent<HTMLButtonElement>
  ) => void | Promise<void>;
}

export const Button = ({ disabled, onClick, type, ...props }: ButtonProps) => {
  const [pending, setPending] = useState(false);

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    const result = onClick?.(event);

    if (!(result instanceof Promise)) {
      return;
    }

    setPending(true);
    // A rejection still surfaces as unhandled, for error tracking.
    void result.finally(() => setPending(false));
  };

  return (
    <button
      {...props}
      // oxlint-disable-next-line react/button-has-type -- callers pick submit; default is "button"
      type={type ?? "button"}
      data-ds="button"
      disabled={disabled === true || pending}
      aria-busy={pending ? true : undefined}
      onClick={handleClick}
    />
  );
};

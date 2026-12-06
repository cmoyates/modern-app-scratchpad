import { Link, useLocation } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { signInSearch } from "../../lib/redirect-target";

// A signed-out notice's way to `/account`: signing in returns to this page.
export const SignInLink = ({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className?: string;
}) => {
  const href = useLocation({ select: (location) => location.href });

  return (
    <Link className={className} search={signInSearch(href)} to="/account">
      {children}
    </Link>
  );
};

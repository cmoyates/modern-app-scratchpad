// A full-screen message in place of the session: connecting, ended, refused.
import type { ReactNode } from "react";

export const SessionNotice = ({
  children,
  title,
}: {
  readonly title: string;
  // Explanation and actions.
  readonly children?: ReactNode;
}) => (
  <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
    <h1 className="mb-0">{title}</h1>
    {children}
  </main>
);

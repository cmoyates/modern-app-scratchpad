import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRoute,
  useLocation,
} from "@tanstack/react-router";
import { useEffect } from "react";
import type { ReactNode } from "react";

import { SessionLink } from "../components/account/session-link";
import { startBrowserErrorTracking } from "../lib/browser-error-tracking";

import appCss from "../styles.css?url";

const RootDocument = ({ children }: Readonly<{ children: ReactNode }>) => (
  <html lang="en">
    <head>
      <HeadContent />
    </head>
    <body>
      {/* Base UI: its own stacking context, so portaled popups sit above it. */}
      <div className="isolate">{children}</div>
      <Scripts />
    </body>
  </html>
);

const AppNav = () => (
  <nav>
    <Link to="/">Home</Link>
    <Link to="/notes">Notes</Link>
    <Link to="/scratch">Scratch</Link>
    <SessionLink />
  </nav>
);

const RootComponent = () => {
  useEffect(startBrowserErrorTracking, []);

  // The guest's page has no assessor chrome (#39): a guest has no account.
  const isGuestPage = useLocation({
    select: (location) => location.pathname === "/join",
  });

  return (
    <RootDocument>
      {isGuestPage ? null : <AppNav />}
      <Outlet />
    </RootDocument>
  );
};

export const Route = createRootRoute({
  component: RootComponent,
  head: () => ({
    links: [{ href: appCss, rel: "stylesheet" }],
    meta: [
      { charSet: "utf-8" },
      { content: "width=device-width, initial-scale=1", name: "viewport" },
      { title: "Modern App Scratchpad" },
    ],
  }),
  notFoundComponent: () => <p>Not found.</p>,
});

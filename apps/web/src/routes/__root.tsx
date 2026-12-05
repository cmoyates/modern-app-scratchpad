import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRoute,
  useMatches,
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
    <Link to="/subjects">Subjects</Link>
    <SessionLink />
  </nav>
);

const RootComponent = () => {
  useEffect(startBrowserErrorTracking, []);

  // Bare routes (`staticData.layout`) fill the viewport with no nav: the
  // live session screens, and the guest's page (#39), which has no account.
  const isBare = useMatches({
    select: (matches) =>
      matches.some((match) => match.staticData.layout === "bare"),
  });

  return (
    <RootDocument>
      {isBare ? (
        <Outlet />
      ) : (
        <div className="mx-auto max-w-3xl p-6">
          <AppNav />
          <Outlet />
        </div>
      )}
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

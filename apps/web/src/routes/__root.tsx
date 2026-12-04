import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRoute,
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

const RootComponent = () => {
  useEffect(startBrowserErrorTracking, []);

  return (
    <RootDocument>
      <nav>
        <Link to="/">Home</Link>
        <Link to="/notes">Notes</Link>
        <Link to="/scratch">Scratch</Link>
        <SessionLink />
      </nav>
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

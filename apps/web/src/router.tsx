import { createRouter } from "@tanstack/react-router";

import { reportBrowserError } from "./lib/browser-error-tracking";
import { routeTree } from "./routeTree.gen";

export const getRouter = () =>
  createRouter({
    defaultOnCatch: (error) => {
      void reportBrowserError(error);
    },
    defaultPreload: "intent",
    routeTree,
    scrollRestoration: true,
  });

declare module "@tanstack/react-router" {
  interface StaticDataRouteOption {
    // `bare`: the route fills the viewport, with no nav or page column (the
    // live session screens). Default: a document page.
    layout?: "bare";
  }
}

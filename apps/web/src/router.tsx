import { createRouter } from "@tanstack/react-router";

import { reportBrowserError } from "./lib/browser-error-tracking";
import { routeTree } from "./routeTree.gen";

export const getRouter = () =>
  createRouter({
    defaultOnCatch: reportBrowserError,
    defaultPreload: "intent",
    routeTree,
    scrollRestoration: true,
  });

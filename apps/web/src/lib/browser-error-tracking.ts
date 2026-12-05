// Browser error tracking: uncaught errors, unhandled rejections and route
// render errors → PostHog `$exception` events. Error tracking only: no
// pageviews, autocapture, recordings or cookies.
//
// posthog-js is imported on first use, so it stays out of the entry chunk.
// Errors thrown before it loads are only caught by the router hook.
import type { BeforeSendFn, PostHogConfig } from "posthog-js";

const postHogProjectToken = import.meta.env.POSTHOG_PROJECT_TOKEN?.trim() ?? "";

const missingTokenMessage =
  "POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once POSTHOG_PROJECT_TOKEN is configured";

// A page URL's fragment never leaves the browser: on the join page it's a
// viewer invitation (#39). posthog-js fills page URLs into several properties
// (`$current_url`, `$session_entry_url`, `$initial_current_url`, ...), so
// `disable_capture_url_hashes` drops fragments where it builds them, and this
// cuts any left in a property named `...url`, in case a version adds one.
const isUrlProperty = (key: string) => key.toLowerCase().endsWith("url");

const withoutFragment = (url: string) => {
  const fragmentStart = url.indexOf("#");

  return fragmentStart === -1 ? url : url.slice(0, fragmentStart);
};

// Runs on every event before it leaves the browser.
export const withoutPageUrlFragments: BeforeSendFn = (event) => {
  if (event === null) {
    return null;
  }

  for (const [key, url] of Object.entries(event.properties)) {
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- PostHog types properties as any: this is the boundary parse, and a non-string is left alone
    if (isUrlProperty(key) && typeof url === "string") {
      event.properties[key] = withoutFragment(url);
    }
  }

  return event;
};

// Error tracking only: no pageviews, autocapture, recordings, surveys or
// cookies. `disable_capture_url_hashes` is what keeps the fragment out of
// requests posthog-js makes itself (`/flags`), which `before_send` never sees
// (seen in a browser, posthog-js 1.457.5, 2026-12-05).
export const postHogConfig = {
  api_host: "https://us.i.posthog.com",
  autocapture: false,
  before_send: withoutPageUrlFragments,
  capture_exceptions: true,
  capture_pageleave: false,
  capture_pageview: false,
  disable_capture_url_hashes: true,
  disable_session_recording: true,
  disable_surveys: true,
  persistence: "memory",
} satisfies Partial<PostHogConfig>;

let loadedPostHog: ReturnType<typeof loadPostHog> | undefined;

const loadPostHog = async () => {
  const { default: posthog } = await import("posthog-js");

  posthog.init(postHogProjectToken, postHogConfig);
  posthog.register({
    // The browser can't see the Alchemy stage; `dev`/`live` match the stage
    // prefixes (`dev_<user>`, `live_<user>`) on server events.
    "deployment.environment.name": import.meta.env.DEV ? "dev" : "live",
    "service.name": "web-browser",
    "service.version": import.meta.env.SERVICE_VERSION ?? "unknown",
  });

  return posthog;
};

const postHog = async () => {
  if (postHogProjectToken === "" || typeof window === "undefined") {
    return;
  }

  loadedPostHog ??= loadPostHog();

  return await loadedPostHog;
};

// Called once the app runs in the browser.
export const startBrowserErrorTracking = () => {
  if (postHogProjectToken === "" && import.meta.env.DEV) {
    // oxlint-disable-next-line no-console -- the required loud dev warning
    console.error(missingTokenMessage);
  }

  void postHog();
};

// The router's error boundary catches render errors before `window.onerror`.
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- a render can throw any value; PostHog normalizes it
export const reportBrowserError = async (error: unknown) => {
  const posthog = await postHog();

  posthog?.captureException(error);
};

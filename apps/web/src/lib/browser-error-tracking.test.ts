// The no-secrets rule in the browser: a page URL's fragment (on the join page,
// a viewer invitation) never leaves in an error event.
import type { CaptureResult } from "posthog-js";
import { describe, expect, it } from "vitest";

import {
  postHogConfig,
  withoutPageUrlFragments,
} from "./browser-error-tracking";

const invitationUrl = "https://web.test/join/session-1#invitation=secret-token";

const eventWith = (properties: CaptureResult["properties"]) =>
  ({
    event: "$exception",
    properties,
    uuid: "event-1",
  }) satisfies CaptureResult;

describe("withoutPageUrlFragments", () => {
  // posthog-js 1.457 sets `$current_url` and `$session_entry_url` on every
  // event (seen in a browser, 2026-12-05), `$initial_current_url` on some.
  it("cuts the fragment from every page URL property", () => {
    const sent = withoutPageUrlFragments(
      eventWith({
        $current_url: invitationUrl,
        $initial_current_url: invitationUrl,
        $session_entry_url: invitationUrl,
      })
    );

    expect(sent?.properties).toEqual({
      $current_url: "https://web.test/join/session-1",
      $initial_current_url: "https://web.test/join/session-1",
      $session_entry_url: "https://web.test/join/session-1",
    });
    expect(JSON.stringify(sent)).not.toContain("secret-token");
  });

  it("leaves a URL without a fragment and every other property as they are", () => {
    const sent = withoutPageUrlFragments(
      eventWith({
        $current_url: "https://web.test/subjects?tab=archived",
        $exception_type: "TypeError",
        $initial_current_url: 42,
      })
    );

    expect(sent?.properties).toEqual({
      $current_url: "https://web.test/subjects?tab=archived",
      $exception_type: "TypeError",
      $initial_current_url: 42,
    });
  });

  // Both layers stay on: posthog-js's own `/flags` request carries the page
  // URL and never passes `before_send`, so only the option covers it.
  it("is installed, and posthog-js drops fragments itself", () => {
    expect(postHogConfig.before_send).toBe(withoutPageUrlFragments);
    expect(postHogConfig.disable_capture_url_hashes).toBe(true);
  });
});

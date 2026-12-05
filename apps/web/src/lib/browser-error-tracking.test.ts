// The no-secrets rule in the browser: a page URL's fragment (on the join page,
// a viewer invitation) never leaves in an error event.
import type { CaptureResult } from "posthog-js";
import { describe, expect, it } from "vitest";

import { withoutPageUrlFragments } from "./browser-error-tracking";

const invitationUrl = "https://web.test/join/session-1#invitation=secret-token";

const eventWith = (properties: CaptureResult["properties"]) =>
  ({
    event: "$exception",
    properties,
    uuid: "event-1",
  }) satisfies CaptureResult;

describe("withoutPageUrlFragments", () => {
  it("cuts the fragment from both page URL properties", () => {
    const sent = withoutPageUrlFragments(
      eventWith({
        $current_url: invitationUrl,
        $initial_current_url: invitationUrl,
      })
    );

    expect(sent?.properties).toEqual({
      $current_url: "https://web.test/join/session-1",
      $initial_current_url: "https://web.test/join/session-1",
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
});

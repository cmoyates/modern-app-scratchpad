import { useAtom, useAtomValue } from "@effect/atom-react";
import type { RedeemRefusal } from "@repo/contracts/session-control";
import { useLocation } from "@tanstack/react-router";
import { AsyncResult } from "effect/reactivity";
import type { Atom } from "effect/reactivity";
import { useEffect, useState } from "react";

import { Button } from "../../design-system/components/button";
import {
  guestConnectionAtom,
  guestSeatAtom,
  joinAtom,
} from "../../lib/guest-seat";
import type { GuestConnection } from "../../lib/guest-seat";

const joinFailedMessage = "Couldn't join. Check your connection and try again.";

const askForNewLink = "Ask the assessor for a new link.";

const refusalMessages: Record<RedeemRefusal, string> = {
  already_used: `This link was already used on another device. ${askForNewLink}`,
  expired: `This link has expired. ${askForNewLink}`,
  invalid: `This link doesn't work. ${askForNewLink}`,
  replaced: `This link was replaced by a newer one. ${askForNewLink}`,
  session_ended: "This session has ended.",
};

const closedMessages: Record<
  Extract<GuestConnection, { _tag: "Closed" }>["reason"],
  string
> = {
  ended: "The session has ended. Thank you!",
  expired: `Your access has expired. ${askForNewLink}`,
  lost: "Couldn't reconnect. Reload the page to try again.",
  replaced: `This seat moved to a newer link. ${askForNewLink}`,
};

const connectionMessage = (connection: GuestConnection) => {
  switch (connection._tag) {
    case "Connecting": {
      return "Connecting…";
    }

    case "Connected": {
      return `You're in. Waiting for the assessor (question ${connection.questionIndex + 1} of ${connection.questionCount}).`;
    }

    case "Reconnecting": {
      return "Connection lost. Reconnecting…";
    }

    case "Closed": {
      return closedMessages[connection.reason];
    }

    default: {
      return "";
    }
  }
};

const forgetInvitationInAddressBar = () =>
  window.history.replaceState(
    window.history.state,
    "",
    `${window.location.pathname}${window.location.search}`
  );

const SeatConnection = () => {
  const connection = useAtomValue(guestConnectionAtom);

  const message = AsyncResult.isSuccess(connection)
    ? connectionMessage(connection.value)
    : "Connecting…";

  return <output className="mt-4 block">{message}</output>;
};

type JoinResult = Atom.Type<typeof joinAtom>;

// What the last Join means for the link on screen: nothing (no Join yet, or
// one for an older link), joined, or the message to show.
const joinFeedback = (joinResult: JoinResult, forThisLink: boolean) => {
  if (!forThisLink) {
    return { alert: null, joined: false };
  }

  if (AsyncResult.isFailure(joinResult)) {
    return { alert: joinFailedMessage, joined: false };
  }

  if (!AsyncResult.isSuccess(joinResult)) {
    return { alert: null, joined: false };
  }

  return joinResult.value._tag === "Joined"
    ? { alert: null, joined: true }
    : { alert: refusalMessages[joinResult.value.refusal], joined: false };
};

const NoLink = () => (
  <p>
    Open the link the assessor sent you to join.{" "}
    {askForNewLink.replace("Ask", "Or ask")}
  </p>
);

// The guest's join flow: a Join button for a link (an explicit POST, never on
// load), then this browser's seat and its connection.
export const GuestJoin = () => {
  // The invitation is the link's fragment: it never reaches a server, and it's
  // removed from the address bar after joining. Followed through the router,
  // so a newer link opened in this tab (only the fragment changes) is used.
  const fragment = useLocation({ select: (location) => location.hash });
  const invitation = fragment === "" ? null : fragment;
  const seat = useAtomValue(guestSeatAtom);
  const [joinResult, join] = useAtom(joinAtom);
  // The invitation the last Join was for: a newer link shows Join again.
  const [joinedWith, setJoinedWith] = useState<string | null>(null);

  const { alert, joined } = joinFeedback(
    joinResult,
    invitation !== null && invitation === joinedWith
  );

  useEffect(() => {
    if (joined) {
      forgetInvitationInAddressBar();
    }
  }, [joined]);

  if (invitation === null || joined) {
    return seat === null ? <NoLink /> : <SeatConnection />;
  }

  return (
    <div className="mt-4 flex flex-col items-start gap-3">
      <p>The assessor invited you to a live session in this browser.</p>
      <Button
        disabled={joinResult.waiting}
        onClick={() => {
          setJoinedWith(invitation);
          join(invitation);
        }}
        size="lg"
      >
        {joinResult.waiting ? "Joining…" : "Join"}
      </Button>
      {alert === null ? null : <p role="alert">{alert}</p>}
    </div>
  );
};

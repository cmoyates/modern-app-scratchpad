import { useAtom, useAtomValue } from "@effect/atom-react";
import type { RedeemRefusal } from "@repo/contracts/session-control";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { AsyncResult } from "effect/reactivity";
import type { Atom } from "effect/reactivity";
import { useEffect } from "react";

import { Button } from "../../design-system/components/button";
import { guestSeatAtom, joinAtom } from "../../lib/guest-seat";
import { SessionNotice } from "../assessment/session-notice";
import { ViewerSession } from "../assessment/viewer-session";

const joinFailedMessage = "Couldn't join. Check your connection and try again.";

const askForNewLink = "Ask the assessor for a new link.";

const refusalMessages: Record<RedeemRefusal, string> = {
  already_used: `This link was already used on another device. ${askForNewLink}`,
  expired: `This link has expired. ${askForNewLink}`,
  invalid: `This link doesn't work. ${askForNewLink}`,
  replaced: `This link was replaced by a newer one. ${askForNewLink}`,
  session_ended: "This session has ended.",
};

type JoinResult = Atom.Type<typeof joinAtom>;

// What the last Join means for the link on screen: nothing (no Join yet, or
// one for an older link), joined, or the message to show.
const joinFeedback = (joinResult: JoinResult, invitation: string) => {
  if (AsyncResult.isFailure(joinResult)) {
    return { alert: joinFailedMessage, joined: false };
  }

  const isForThisLink =
    AsyncResult.isSuccess(joinResult) &&
    joinResult.value.invitation === invitation;

  if (!isForThisLink) {
    return { alert: null, joined: false };
  }

  return joinResult.value._tag === "Joined"
    ? { alert: null, joined: true }
    : { alert: refusalMessages[joinResult.value.refusal], joined: false };
};

const JoinPrompt = ({ invitation }: { invitation: string }) => {
  const [joinResult, join] = useAtom(joinAtom);
  const navigate = useNavigate();
  const { alert, joined } = joinFeedback(joinResult, invitation);

  // Joined: drop the invitation from the address bar (and history), so the
  // page shows the session.
  useEffect(() => {
    if (joined) {
      void navigate({ hash: "", replace: true, to: "." });
    }
  }, [joined, navigate]);

  return (
    <SessionNotice title="Join the session">
      <p>The assessor invited you to a live session in this browser.</p>
      <Button
        disabled={joinResult.waiting}
        onClick={() => {
          join(invitation);
        }}
        size="lg"
      >
        {joinResult.waiting ? "Joining…" : "Join"}
      </Button>
      {alert === null ? null : <p role="alert">{alert}</p>}
    </SessionNotice>
  );
};

// The guest's join flow: a Join button for a link (an explicit POST, never on
// load), then this browser's seat in the session.
export const GuestJoin = () => {
  // The invitation is the link's fragment: it never reaches a server, and it's
  // removed from the address bar after joining. Followed through the router,
  // so a newer link opened in this tab (only the fragment changes) is used.
  const fragment = useLocation({ select: (location) => location.hash });
  const seat = useAtomValue(guestSeatAtom);

  if (fragment !== "") {
    return <JoinPrompt invitation={fragment} />;
  }

  if (seat === null) {
    return (
      <SessionNotice title="Join the session">
        <p>
          Open the link the assessor sent you to join.{" "}
          {askForNewLink.replace("Ask", "Or ask")}
        </p>
      </SessionNotice>
    );
  }

  return <ViewerSession />;
};

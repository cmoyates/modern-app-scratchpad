// The viewer's screen (#30): the image, and taps. No assessor chrome, and
// only what `ViewerView` carries: no answer key, notes or region ids.
import { useAtomSet, useAtomValue } from "@effect/atom-react";
import type { ViewerView } from "@repo/domain/assessment-session";
import { AsyncResult } from "effect/reactivity";

import { viewerSessionAtoms } from "../../lib/guest-seat";
import type {
  SessionClosedReason,
  SessionConnection,
} from "../../lib/session-client";
import { ConnectionStatus } from "./connection-status";
import { SessionLayout } from "./session-layout";
import { SessionNotice } from "./session-notice";
import { StimulusStage } from "./stimulus-stage";

const askForNewLink = "Ask the assessor for a new link.";

const closedMessages: Record<SessionClosedReason, string> = {
  ended: "The session has ended. Thank you!",
  expired: `Your access has expired. ${askForNewLink}`,
  replaced: `This seat moved to a newer link. ${askForNewLink}`,
};

const ViewerStage = ({
  connection,
  imageUrl,
  view,
}: {
  connection: SessionConnection;
  imageUrl: string | null;
  view: ViewerView;
}) => {
  const sendCommand = useAtomSet(viewerSessionAtoms.command);
  const isConnected = connection._tag === "Connected";

  const regions = view.question.regions.map((rect, index) => ({
    look:
      index === view.selectedRegionIndex
        ? ("selected" as const)
        : ("idle" as const),
    rect,
  }));

  return (
    <SessionLayout
      header={
        <>
          <ConnectionStatus connection={connection} />
          <span className="text-muted-foreground text-sm">
            {view.questionIndex + 1} of {view.questionCount}
          </span>
        </>
      }
      stage={
        <StimulusStage
          imageUrl={imageUrl}
          onTap={
            isConnected
              ? (point) =>
                  sendCommand({
                    _tag: "Tap",
                    point,
                    questionId: view.question.id,
                  })
              : undefined
          }
          regions={regions}
        />
      }
      tiles={["You", "Assessor"]}
    />
  );
};

export const ViewerSession = () => {
  const result = useAtomValue(viewerSessionAtoms.state);

  if (!AsyncResult.isSuccess(result)) {
    return <SessionNotice title="Connecting…" />;
  }

  const { connection, stimuli, view } = result.value;

  if (connection._tag === "Closed") {
    return (
      <SessionNotice title="You're out of the session">
        <p>{closedMessages[connection.reason]}</p>
      </SessionNotice>
    );
  }

  if (view?._tag !== "ViewerView") {
    return <SessionNotice title="Connecting…" />;
  }

  if (view.view.status !== "active") {
    return <SessionNotice title={closedMessages.ended} />;
  }

  return (
    <ViewerStage
      connection={connection}
      imageUrl={stimuli.get(view.view.question.stimulus.assetId)?.url ?? null}
      view={view.view}
    />
  );
};

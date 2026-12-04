// The viewer's screen (#30): the image, and taps. No assessor chrome, and
// only what `ViewerView` carries: no answer key, notes or region ids.
import { useAtomSet, useAtomValue } from "@effect/atom-react";
import type { ViewerView } from "@repo/domain/assessment-session";
import { AsyncResult } from "effect/reactivity";

import { viewerCommandAtom, viewerStateAtom } from "../../lib/guest-seat";
import type {
  SessionClosedReason,
  SessionConnection,
} from "../../lib/session-client";
import { ConnectionStatus } from "./connection-status";
import { SessionLayout } from "./session-layout";
import { SessionNotice } from "./session-notice";
import { StimulusStage } from "./stimulus-stage";

const askForNewLink = "Ask the assessor for a new link.";

const closedNotices: Record<
  SessionClosedReason,
  { readonly title: string; readonly body: string }
> = {
  ended: { body: "Thank you!", title: "The session has ended" },
  expired: { body: askForNewLink, title: "Your access has expired" },
  replaced: {
    body: askForNewLink,
    title: "This seat moved to a newer link",
  },
};

const ClosedNotice = ({ reason }: { reason: SessionClosedReason }) => (
  <SessionNotice title={closedNotices[reason].title}>
    <p>{closedNotices[reason].body}</p>
  </SessionNotice>
);

const ViewerStage = ({
  connection,
  imageUrl,
  view,
}: {
  connection: SessionConnection;
  imageUrl: string | null;
  view: ViewerView;
}) => {
  const sendCommand = useAtomSet(viewerCommandAtom);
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
              ? (point) => {
                  sendCommand({
                    _tag: "Tap",
                    point,
                    questionId: view.question.id,
                  });
                }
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
  const result = useAtomValue(viewerStateAtom);

  if (!AsyncResult.isSuccess(result)) {
    return <SessionNotice title="Connecting…" />;
  }

  const { connection, stimuli, view } = result.value;

  if (connection._tag === "Closed") {
    return <ClosedNotice reason={connection.reason} />;
  }

  if (view?._tag !== "ViewerView") {
    return <SessionNotice title="Connecting…" />;
  }

  if (view.view.status !== "active") {
    return <ClosedNotice reason="ended" />;
  }

  return (
    <ViewerStage
      connection={connection}
      imageUrl={stimuli.get(view.view.question.stimulus.assetId)?.url ?? null}
      view={view.view}
    />
  );
};

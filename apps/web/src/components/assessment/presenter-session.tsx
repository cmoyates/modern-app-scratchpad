// The presenter's screen (#30): the image with every tap and who made it, the
// answer's region, progression, the two exits (each behind a confirm step)
// and a new viewer link.
import {
  useAtom,
  useAtomRefresh,
  useAtomSet,
  useAtomValue,
} from "@effect/atom-react";
import type { SessionFinalization } from "@repo/contracts/session-socket";
import type {
  PresenterView,
  SessionOutcome,
} from "@repo/domain/assessment-session";
import { Link } from "@tanstack/react-router";
import { Option } from "effect";
import { AsyncResult } from "effect/reactivity";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "../../design-system/components/alert-dialog";
import { Button } from "../../design-system/components/button";
import { Input } from "../../design-system/components/input";
import {
  inviteViewerAtom,
  presenterCommandAtom,
  presenterStateAtom,
  startSessionAtom,
} from "../../lib/presenter-session";
import type {
  SessionCommandInput,
  SessionConnection,
} from "../../lib/session-client";
import { SignInLink } from "../account/sign-in-link";
import { ConnectionStatus } from "./connection-status";
import { SessionLayout } from "./session-layout";
import { SessionNotice } from "./session-notice";
import { StimulusStage } from "./stimulus-stage";
import type { StageMarker } from "./stimulus-stage";

const outcomeTitles: Record<SessionOutcome, string> = {
  completed: "Assessment complete",
  discarded: "Exited without saving",
  expired_incomplete: "Session timed out",
  saved_incomplete: "Saved and exited",
};

// Where the save to D1 is (#40). Until the session says, it's saving.
const saveMessage = (
  outcome: SessionOutcome,
  finalization: SessionFinalization | null
) => {
  if (finalization === "retrying") {
    return "Not saved yet. Retrying…";
  }

  if (finalization !== "saved") {
    return "Saving…";
  }

  return outcome === "discarded" ? "Nothing was kept." : "Saved.";
};

// By error tag; anything else (or no error) gets the generic message.
const startFailureMessages = new Map([
  ["AttemptNotFoundError", "There's no such attempt."],
  ["AttemptTransitionRejectedError", "This attempt has already ended."],
  ["UnauthorizedError", "Sign in to run this session."],
]);

const startFailureMessage = (error: Option.Option<{ readonly _tag: string }>) =>
  startFailureMessages.get(Option.getOrUndefined(error)?._tag ?? "") ??
  "Couldn't start the session. Check your connection and try again.";

interface ConfirmProps {
  readonly label: string;
  readonly title: string;
  readonly description: string;
  readonly confirmLabel: string;
  readonly look: "outline" | "destructive";
  readonly disabled: boolean;
  readonly onConfirm: () => void;
}

const ConfirmButton = ({
  confirmLabel,
  description,
  disabled,
  label,
  look,
  onConfirm,
  title,
}: ConfirmProps) => (
  <AlertDialog>
    <AlertDialogTrigger
      disabled={disabled}
      render={<Button variant={look === "destructive" ? "ghost" : "outline"} />}
    >
      {label}
    </AlertDialogTrigger>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Keep going</AlertDialogCancel>
        <AlertDialogAction
          onClick={onConfirm}
          variant={look === "destructive" ? "destructive" : "default"}
        >
          {confirmLabel}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
);

// "Issue a new link": the link shows here only, in memory; issuing another
// revokes it and the seat it bound.
const ViewerLink = ({
  attemptId,
  disabled,
}: {
  attemptId: string;
  disabled: boolean;
}) => {
  const [invite, issue] = useAtom(inviteViewerAtom);

  const link = AsyncResult.isSuccess(invite)
    ? `${window.location.origin}/join#${invite.value.invitation}`
    : null;

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <ConfirmButton
        confirmLabel="Issue link"
        description="The viewer's current link and seat stop working. Send them the new link."
        disabled={disabled || invite.waiting}
        label={link === null ? "Viewer link" : "New viewer link"}
        look="outline"
        onConfirm={() => {
          issue({ payload: { id: attemptId } });
        }}
        title="Issue a new viewer link?"
      />
      {link === null ? null : (
        <>
          <Input
            aria-label="Viewer link"
            className="w-56 min-w-0"
            readOnly
            value={link}
          />
          <Button
            onClick={() => {
              void navigator.clipboard.writeText(link);
            }}
            variant="secondary"
          >
            Copy
          </Button>
        </>
      )}
      {AsyncResult.isFailure(invite) ? (
        <p className="text-destructive text-sm" role="alert">
          Couldn&apos;t issue a link. Try again.
        </p>
      ) : null}
    </div>
  );
};

const markersOf = (view: PresenterView) =>
  view.taps.map((tap, index) => ({
    id: tap.commandId,
    label: tap.by === "presenter" ? "P" : "V",
    look: index === view.taps.length - 1 ? "answer" : "earlier",
    point: tap.point,
  })) satisfies StageMarker[];

const PresenterStage = ({
  attemptId,
  connection,
  imageUrl,
  view,
}: {
  attemptId: string;
  connection: SessionConnection;
  imageUrl: string | null;
  view: PresenterView;
}) => {
  const sendCommand = useAtomSet(presenterCommandAtom(attemptId));
  const isConnected = connection._tag === "Connected";
  const { question } = view;
  const isLast = view.questionIndex === view.questionCount - 1;

  const send = (command: SessionCommandInput) => {
    sendCommand(command);
  };

  const regions = question.regions.map((region) => ({
    look:
      region.id === view.answer?.regionId
        ? ("selected" as const)
        : ("idle" as const),
    rect: region.rect,
  }));

  return (
    <SessionLayout
      footer={
        <>
          <Button
            disabled={!isConnected || view.questionIndex === 0}
            onClick={() => {
              send({ _tag: "Previous", questionId: question.id });
            }}
            variant="outline"
          >
            Previous
          </Button>
          <Button
            disabled={!isConnected}
            onClick={() => {
              send({ _tag: "Next", questionId: question.id });
            }}
          >
            {isLast ? "Finish" : "Next"}
          </Button>
          <ConfirmButton
            confirmLabel="Save and exit"
            description="The answers so far are kept and the attempt ends as incomplete. It can't be resumed."
            disabled={!isConnected}
            label="Save and exit"
            look="outline"
            onConfirm={() => {
              send({ _tag: "SaveAndExit" });
            }}
            title="Save and exit?"
          />
          <ConfirmButton
            confirmLabel="Exit without saving"
            description="Nothing from this session is kept, and the attempt can't be resumed."
            disabled={!isConnected}
            label="Exit without saving"
            look="destructive"
            onConfirm={() => {
              send({ _tag: "ExitWithoutSaving" });
            }}
            title="Exit without saving?"
          />
          <ViewerLink attemptId={attemptId} disabled={!isConnected} />
        </>
      }
      header={
        <>
          <ConnectionStatus connection={connection} />
          <span className="text-sm font-medium">
            Question {view.questionIndex + 1} of {view.questionCount}
          </span>
          <span className="text-muted-foreground text-sm">
            {view.answeredQuestionIds.length} answered
          </span>
          {question.adminNotes === undefined ? null : (
            <span className="text-sm">{question.adminNotes}</span>
          )}
        </>
      }
      stage={
        <StimulusStage
          imageUrl={imageUrl}
          markers={markersOf(view)}
          onTap={
            isConnected
              ? (point) => {
                  send({ _tag: "Tap", point, questionId: question.id });
                }
              : undefined
          }
          regions={regions}
        />
      }
      tiles={["You", "Participant"]}
    />
  );
};

const BackToAccount = () => (
  <SignInLink className="text-sm">Account</SignInLink>
);

export const PresenterSession = ({ attemptId }: { attemptId: string }) => {
  const result = useAtomValue(presenterStateAtom(attemptId));
  // A fresh credential: `startAttemptSession` re-enters a live session.
  const restart = useAtomRefresh(startSessionAtom(attemptId));

  if (AsyncResult.isFailure(result)) {
    return (
      <SessionNotice title="Session unavailable">
        <p>{startFailureMessage(AsyncResult.error(result))}</p>
        <Button onClick={restart}>Try again</Button>
        <BackToAccount />
      </SessionNotice>
    );
  }

  if (!AsyncResult.isSuccess(result)) {
    return <SessionNotice title="Starting the session…" />;
  }

  const { connection, finalization, stimuli, view } = result.value;

  // An ended session's notice outlasts its sockets: they close (4410) once
  // the results are saved.
  if (view?._tag === "PresenterView" && view.view.status !== "active") {
    return (
      <SessionNotice title={outcomeTitles[view.view.status]}>
        <p>
          {view.view.answeredQuestionIds.length} of {view.view.questionCount}{" "}
          questions answered.
        </p>
        <output className="text-muted-foreground text-sm">
          {saveMessage(view.view.status, finalization)}
        </output>
        {view.view.status === "discarded" ? null : (
          <Link params={{ attemptId }} to="/attempts/$attemptId/results">
            View results
          </Link>
        )}
        <BackToAccount />
      </SessionNotice>
    );
  }

  if (connection._tag === "Closed") {
    return (
      <SessionNotice title="Disconnected">
        <p>This screen&apos;s access to the session ended.</p>
        <Button onClick={restart}>Reconnect</Button>
      </SessionNotice>
    );
  }

  if (view?._tag !== "PresenterView") {
    return <SessionNotice title="Connecting…" />;
  }

  return (
    <PresenterStage
      attemptId={attemptId}
      connection={connection}
      imageUrl={stimuli.get(view.view.question.stimulus.assetId)?.url ?? null}
      view={view.view}
    />
  );
};

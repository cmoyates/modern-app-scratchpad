import { useAtomSet } from "@effect/atom-react";
import { Cause, Exit, Option } from "effect";
import { useState } from "react";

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
import { cancelAttemptFailureMessage } from "../../lib/new-attempt-view";
import { attemptsKey, cancelAttemptAtom } from "../../lib/subject-detail";

// `Cancel attempt` behind a confirmation, for an attempt that never started.
// The list reloads itself, and the attempt then shows as cancelled.
export const CancelAttempt = ({
  attemptId,
}: {
  readonly attemptId: string;
}) => {
  const cancel = useAtomSet(cancelAttemptAtom, { mode: "promiseExit" });
  const [failure, setFailure] = useState<string>();
  const [isWorking, setIsWorking] = useState(false);

  const run = async () => {
    setFailure(undefined);
    setIsWorking(true);

    const exit = await cancel({
      payload: { id: attemptId },
      reactivityKeys: [attemptsKey],
    });

    setIsWorking(false);

    if (Exit.isFailure(exit)) {
      const tag = Option.getOrUndefined(
        Cause.findErrorOption(exit.cause)
      )?._tag;

      setFailure(cancelAttemptFailureMessage(tag));
    }
  };

  return (
    <>
      <AlertDialog>
        <AlertDialogTrigger
          disabled={isWorking}
          render={<Button size="sm" variant="outline" />}
        >
          Cancel attempt
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel this attempt?</AlertDialogTitle>
            <AlertDialogDescription>
              It was never started. It stays in the list as cancelled and
              can&apos;t be started later.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                void run();
              }}
              variant="destructive"
            >
              Cancel attempt
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {failure === undefined ? null : (
        <p className="text-destructive basis-full text-sm" role="alert">
          {failure}
        </p>
      )}
    </>
  );
};

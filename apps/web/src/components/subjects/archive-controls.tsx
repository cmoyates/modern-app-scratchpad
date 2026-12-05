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
import {
  archiveSubjectAtom,
  restoreSubjectAtom,
} from "../../lib/subject-detail";
import { changeFailureMessage } from "../../lib/subject-detail-view";
import { subjectsKey } from "../../lib/subjects";

// `Archive` (behind a confirmation) for an active subject, `Restore` for an
// archived one. The page reloads itself after either (the write carries
// `subjectsKey`).
export const ArchiveControls = ({
  isArchived,
  subjectId,
}: {
  readonly subjectId: string;
  readonly isArchived: boolean;
}) => {
  const archive = useAtomSet(archiveSubjectAtom, { mode: "promiseExit" });
  const restore = useAtomSet(restoreSubjectAtom, { mode: "promiseExit" });
  const [failure, setFailure] = useState<string>();
  const [isWorking, setIsWorking] = useState(false);

  const change = async (run: typeof archive | typeof restore) => {
    setFailure(undefined);
    setIsWorking(true);

    const exit = await run({
      payload: { id: subjectId },
      reactivityKeys: [subjectsKey],
    });

    setIsWorking(false);

    if (Exit.isFailure(exit)) {
      const tag = Option.getOrUndefined(
        Cause.findErrorOption(exit.cause)
      )?._tag;

      setFailure(changeFailureMessage(tag));
    }
  };

  return (
    <div className="flex flex-col gap-2">
      {isArchived ? (
        <Button
          disabled={isWorking}
          onClick={() => {
            void change(restore);
          }}
          variant="outline"
        >
          Restore
        </Button>
      ) : (
        <AlertDialog>
          <AlertDialogTrigger
            disabled={isWorking}
            render={<Button variant="outline" />}
          >
            Archive
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Archive this subject?</AlertDialogTitle>
              <AlertDialogDescription>
                It leaves your subjects list and can&apos;t get new attempts.
                You can restore it any time.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep it</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  void change(archive);
                }}
                variant="destructive"
              >
                Archive subject
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
      {failure === undefined ? null : (
        <p className="text-destructive text-sm" role="alert">
          {failure}
        </p>
      )}
    </div>
  );
};

import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { Cause, Exit, Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import { useId, useState } from "react";

import { Button } from "../../design-system/components/button";
import { Field, FieldLabel } from "../../design-system/components/field";
import {
  NativeSelect,
  NativeSelectOption,
} from "../../design-system/components/native-select";
import {
  createAttemptFailureMessage,
  createAttemptInput,
  newAttemptAvailability,
} from "../../lib/new-attempt-view";
import {
  assessmentTitlesAtom,
  attemptsKey,
  createAttemptAtom,
} from "../../lib/subject-detail";

// `New attempt` (#157): choose an assessment from the library, then create the
// attempt. The attempts list reloads itself (the write carries `attemptsKey`).
export const NewAttempt = ({
  isArchived,
  subjectId,
}: {
  readonly subjectId: string;
  readonly isArchived: boolean;
}) => {
  const selectId = useId();
  const assessments = useAtomValue(assessmentTitlesAtom);
  const create = useAtomSet(createAttemptAtom, { mode: "promiseExit" });
  const [chosenId, setChosenId] = useState("");
  const [failure, setFailure] = useState<string>();
  const [isWorking, setIsWorking] = useState(false);

  const availability = newAttemptAvailability(isArchived);
  const library = AsyncResult.isSuccess(assessments) ? assessments.value : [];
  const input = createAttemptInput(subjectId, library, chosenId);

  const submit = async () => {
    if (input === null) {
      return;
    }

    setFailure(undefined);
    setIsWorking(true);

    const exit = await create({
      payload: input,
      reactivityKeys: [attemptsKey],
    });

    setIsWorking(false);

    if (Exit.isSuccess(exit)) {
      setChosenId("");

      return;
    }

    const tag = Option.getOrUndefined(Cause.findErrorOption(exit.cause))?._tag;
    setFailure(createAttemptFailureMessage(tag));
  };

  return (
    <div className="flex flex-col gap-2">
      <Field>
        <FieldLabel htmlFor={selectId}>Assessment</FieldLabel>
        <div className="flex flex-wrap items-center gap-2">
          <NativeSelect
            disabled={availability.isDisabled || isWorking}
            id={selectId}
            onChange={(event) => {
              setChosenId(event.currentTarget.value);
              setFailure(undefined);
            }}
            value={chosenId}
          >
            <NativeSelectOption value="">
              Choose an assessment
            </NativeSelectOption>
            {library.map((assessment) => (
              <NativeSelectOption key={assessment.id} value={assessment.id}>
                {assessment.title}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <Button
            disabled={availability.isDisabled || isWorking || input === null}
            onClick={() => {
              void submit();
            }}
          >
            New attempt
          </Button>
        </div>
      </Field>
      {availability.note === null ? null : (
        <p className="text-muted-foreground text-sm">{availability.note}</p>
      )}
      {failure === undefined ? null : (
        <p className="text-destructive text-sm" role="alert">
          {failure}
        </p>
      )}
    </div>
  );
};

// The assessor's subjects (#155): search, the list, a switch for archived
// ones, and a form to add one. Each row links to its subject (#156).
import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import { useState } from "react";

import { Checkbox } from "../../design-system/components/checkbox";
import { Field, FieldLabel } from "../../design-system/components/field";
import { Input } from "../../design-system/components/input";
import { subjectsAtom } from "../../lib/subjects";
import {
  emptyMessage,
  isSignedOut,
  listFailureMessage,
  listInput,
  subjectRows,
} from "../../lib/subjects-view";
import type { SubjectRow } from "../../lib/subjects-view";
import { SignInLink } from "../account/sign-in-link";
import { CreateSubjectForm } from "./create-subject-form";

const SubjectItem = ({ row }: { readonly row: SubjectRow }) => (
  <li className="flex flex-wrap items-baseline gap-x-3 border-b py-2">
    <Link
      className="font-medium"
      params={{ subjectId: row.id }}
      to="/subjects/$subjectId"
    >
      {row.name}
    </Link>
    {row.reference === null ? null : (
      <span className="text-muted-foreground text-sm">{row.reference}</span>
    )}
    {row.isArchived ? (
      <span className="text-muted-foreground text-sm">Archived</span>
    ) : null}
  </li>
);

const SubjectList = ({
  search,
  showArchived,
}: {
  readonly search: string;
  readonly showArchived: boolean;
}) => {
  const result = useAtomValue(subjectsAtom(listInput(search, showArchived)));

  if (AsyncResult.isFailure(result)) {
    const tag = Option.getOrUndefined(AsyncResult.error(result))?._tag;

    if (isSignedOut(tag)) {
      return (
        <p role="alert">
          Sign in to see your subjects. <SignInLink>Go to account</SignInLink>
        </p>
      );
    }

    return <p role="alert">{listFailureMessage(tag)}</p>;
  }

  if (!AsyncResult.isSuccess(result)) {
    return <p>Loading…</p>;
  }

  const rows = subjectRows(result.value);
  const empty = emptyMessage(rows.length, search);

  if (empty !== null) {
    return <p>{empty}</p>;
  }

  return (
    <ul className="m-0 list-none p-0">
      {rows.map((row) => (
        <SubjectItem key={row.id} row={row} />
      ))}
    </ul>
  );
};

export const SubjectsScreen = () => {
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);

  return (
    <main>
      <h1>Subjects</h1>
      <CreateSubjectForm />
      <div className="my-4 flex max-w-sm flex-col gap-3">
        <Field>
          <FieldLabel htmlFor="subjects-search">Search subjects</FieldLabel>
          <Input
            autoComplete="off"
            id="subjects-search"
            onValueChange={setSearch}
            type="search"
            value={search}
          />
        </Field>
        <label className="pointer-coarse:min-h-control flex items-center gap-2 text-sm">
          <Checkbox checked={showArchived} onCheckedChange={setShowArchived} />
          Show archived
        </label>
      </div>
      <SubjectList search={search} showArchived={showArchived} />
    </main>
  );
};

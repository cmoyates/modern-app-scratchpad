// What the subjects screen shows and how its form is read (#155). Plain
// functions, no atoms or React, so they're tested without a browser.
import { CreateSubjectInputSchema } from "@repo/domain/subjects";
import type {
  CreateSubjectInput,
  ListSubjectsInput,
  Subject,
} from "@repo/domain/subjects";
import { Result, Schema, SchemaIssue } from "effect";

export interface SubjectRow {
  readonly id: string;
  readonly name: string;
  // The assessor's own identifier; null when none was given.
  readonly reference: string | null;
  readonly isArchived: boolean;
}

// A schema type with its `readonly` lifted, to fill in one field at a time.
type Draft<T> = { -readonly [K in keyof T]: T[K] };

// The list's input: a blank search is no search; `includeArchived` only when on.
export const listInput = (search: string, showArchived: boolean) => {
  const input: Draft<ListSubjectsInput> = {};
  const q = search.trim();

  if (q !== "") {
    input.q = q;
  }

  if (showArchived) {
    input.includeArchived = true;
  }

  return input satisfies ListSubjectsInput;
};

export const subjectRows = (subjects: readonly Subject[]) =>
  subjects.map(
    (subject) =>
      ({
        id: subject.id,
        isArchived: subject.archivedAt !== null,
        name: subject.displayName,
        reference: subject.reference,
      }) satisfies SubjectRow
  );

// Why an empty list is empty: nothing exists, or the search found nothing.
// Null while there are rows.
export const emptyMessage = (rowCount: number, search: string) => {
  if (rowCount > 0) {
    return null;
  }

  return search.trim() === "" ? "No subjects yet" : "No subjects match";
};

interface CreateFormFields {
  readonly displayName: string;
  readonly reference: string;
}

export interface CreateFormErrors {
  readonly displayName?: string;
  readonly reference?: string;
}

type CreateFormReading =
  | { readonly _tag: "Valid"; readonly input: CreateSubjectInput }
  | { readonly _tag: "Invalid"; readonly errors: CreateFormErrors };

// Which field the schema refused, and why, in words for the field. The
// schema's own messages quote the input, so they're not shown.
export const fieldErrors = (
  issue: SchemaIssue.Issue,
  fields: CreateFormFields
) => {
  const refused = new Set(
    SchemaIssue.makeFormatterStandardSchemaV1()(issue).issues.map(
      (entry) => entry.path?.[0]
    )
  );

  const errors: Draft<CreateFormErrors> = {};

  if (refused.has("displayName")) {
    errors.displayName =
      fields.displayName.trim() === ""
        ? "Enter a name."
        : "That name is too long. Shorten it.";
  }

  if (refused.has("reference")) {
    errors.reference = "That reference is too long. Shorten it.";
  }

  return errors satisfies CreateFormErrors;
};

// The form's text becomes the call's input, by the same schema the server
// decodes with. A reference left blank is omitted (the server refuses an empty
// one); a reference of only spaces counts as blank.
export const readCreateForm = (fields: CreateFormFields) => {
  const candidate: Draft<CreateSubjectInput> = {
    displayName: fields.displayName,
  };

  if (fields.reference.trim() !== "") {
    candidate.reference = fields.reference;
  }

  // `errors: "all"`: report every refused field, not just the first.
  const decoded = Schema.decodeResult(CreateSubjectInputSchema, {
    errors: "all",
  })(candidate);

  if (Result.isSuccess(decoded)) {
    return {
      _tag: "Valid",
      input: decoded.success,
    } as const satisfies CreateFormReading;
  }

  return {
    _tag: "Invalid",
    errors: fieldErrors(decoded.failure.issue, fields),
  } as const satisfies CreateFormReading;
};

// A failed `createSubject`, by error tag; anything else gets the generic one.
const createFailureMessages = new Map([
  ["SubjectsUnavailableError", "Couldn't add the subject. Try again."],
  ["UnauthorizedError", "Sign in to add subjects."],
]);

export const createFailureMessage = (tag: string | undefined) =>
  createFailureMessages.get(tag ?? "") ??
  "Couldn't add the subject. Check your connection and try again.";

// A failed `listSubjects`, by error tag.
const listFailureMessages = new Map([
  ["SubjectsUnavailableError", "Subjects are unavailable right now."],
]);

export const listFailureMessage = (tag: string | undefined) =>
  listFailureMessages.get(tag ?? "") ??
  "Couldn't load subjects. Check your connection and try again.";

export const isSignedOut = (tag: string | undefined) =>
  tag === "UnauthorizedError";

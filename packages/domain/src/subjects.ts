import { Schema } from "effect";

// A subject: the person being assessed. A record one assessor owns, never a
// Better Auth user and never a live-session guest (#39). Its fields are
// personal data: they never go in logs, wide events or analytics (ids only).

export const SubjectIdSchema = Schema.String.check(Schema.isUUID());

const displayNameMaxLength = 200;
const referenceMaxLength = 100;

// Trimmed on decode; an all-space name is empty, so it's rejected.
const DisplayNameSchema = Schema.Trim.check(
  Schema.isNonEmpty(),
  Schema.isMaxLength(displayNameMaxLength)
);

// The assessor's own identifier for the person (a case number, a code).
const ReferenceSchema = Schema.Trim.check(
  Schema.isNonEmpty(),
  Schema.isMaxLength(referenceMaxLength)
);

export const SubjectSchema = Schema.Struct({
  archivedAt: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  displayName: Schema.String,
  id: SubjectIdSchema,
  reference: Schema.NullOr(Schema.String),
  updatedAt: Schema.String,
});

export type Subject = typeof SubjectSchema.Type;

export const CreateSubjectInputSchema = Schema.Struct({
  displayName: DisplayNameSchema,
  reference: Schema.optional(Schema.NullOr(ReferenceSchema)),
});

export type CreateSubjectInput = typeof CreateSubjectInputSchema.Type;

// Omitted fields keep their value; `reference: null` clears it.
export const UpdateSubjectInputSchema = Schema.Struct({
  displayName: Schema.optional(DisplayNameSchema),
  id: SubjectIdSchema,
  reference: Schema.optional(Schema.NullOr(ReferenceSchema)),
});

export type UpdateSubjectInput = typeof UpdateSubjectInputSchema.Type;

// Archived subjects are hidden unless asked for. `q` matches the name or
// reference, case-insensitively.
export const ListSubjectsInputSchema = Schema.Struct({
  includeArchived: Schema.optional(Schema.Boolean),
  q: Schema.optional(Schema.String),
});

export type ListSubjectsInput = typeof ListSubjectsInputSchema.Type;

export const SubjectIdInputSchema = Schema.Struct({ id: SubjectIdSchema });

export type SubjectIdInput = typeof SubjectIdInputSchema.Type;

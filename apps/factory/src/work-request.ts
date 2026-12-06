// A request for work from Grok Bot (S24): the fields it sends, the issue body
// they become, and how a filed request is recognised again. The body is the
// agent's specification once `ready-for-agent` is on it, so it's rendered from
// a fixed template with bounded fields, and nothing in it is hidden.
import { Schema } from "effect";

const WorkRequestKindSchema = Schema.Literals([
  "investigation",
  "implementation",
]);

export type WorkRequestKind = typeof WorkRequestKindSchema.Type;

// Characters GitHub renders as nothing (or not as themselves) that the agent
// still reads. By category, not by list: every format and control character
// except a newline, variation selectors, and the filler characters.
const invisiblePattern =
  /[\p{Cf}\p{Variation_Selector}\u034F\u115F\u1160\u3164\uFFA0]|[^\P{Cc}\n]/u;

const mentionPattern = /(?:^|\W)@[\w-]/u;

// Nothing hidden from a reader: no HTML (a phone shows none of a comment, the
// agent reads all of it), no link definitions, and no @mentions (they notify
// people).
const plainText = (maxLength: number) =>
  Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(maxLength),
    Schema.makeFilter((text) =>
      text.includes("<") ? "must not contain '<' (no HTML)" : undefined
    ),
    Schema.makeFilter((text) =>
      mentionPattern.test(text) ? "must not @mention anyone" : undefined
    ),
    Schema.makeFilter((text) =>
      invisiblePattern.test(text)
        ? "must not contain invisible characters"
        : undefined
    ),
    Schema.makeFilter((text) =>
      // A link reference definition renders as nothing, yet the agent reads
      // it. Its forms are many (indented, quoted, escaped), so no "]:" at all.
      text.includes("]:") ? "must not define hidden Markdown links" : undefined
    )
  );

const oneLine = (maxLength: number) =>
  plainText(maxLength).check(
    Schema.makeFilter((text) =>
      text.includes("\n") ? "must be one line" : undefined
    )
  );

const lines = (maxItems: number) =>
  Schema.Array(oneLine(300)).check(Schema.isMaxLength(maxItems));

export const WorkRequestSchema = Schema.Struct({
  acceptanceCriteria: lines(10).check(Schema.isMinLength(1)),
  goal: plainText(2000),
  // The caller's retry key: the same key returns the issue it filed.
  idempotencyKey: Schema.String.check(Schema.isPattern(/^[\w-]{8,64}$/u)),
  nonGoals: lines(10),
  risk: Schema.Literals(["low", "medium", "high"]),
  title: oneLine(100),
});

export type WorkRequest = typeof WorkRequestSchema.Type;

// The last line of every body the factory files: visible, and how a retry
// finds the issue its key filed. Only the last line counts, so a goal can't
// carry a footer of its own.
const footerPattern =
  /^Filed by the factory for Grok Bot · `(?<kind>investigation|implementation)` · key `(?<key>[\w-]{8,64})`$/u;

const bulleted = (items: readonly string[]) =>
  items.length === 0 ? "None." : items.map((item) => `- ${item}`).join("\n");

const investigationNote =
  "An investigation only: findings, not code. It never authorises implementation.";

export const workRequestBody = (kind: WorkRequestKind, request: WorkRequest) =>
  [
    "## Goal",
    request.goal,
    "## Acceptance criteria",
    bulleted(request.acceptanceCriteria),
    "## Non-goals",
    bulleted(request.nonGoals),
    "## Risk",
    request.risk,
    ...(kind === "investigation" ? [investigationNote] : []),
    "---",
    `Filed by the factory for Grok Bot · \`${kind}\` · key \`${request.idempotencyKey}\``,
  ].join("\n\n");

// The kind and key of a body the factory filed, if it is one.
export const filedRequest = (body: string) => {
  const lastLine = body.trimEnd().split("\n").at(-1) ?? "";
  const groups = footerPattern.exec(lastLine)?.groups;

  if (groups === undefined) {
    return;
  }

  return {
    key: groups.key ?? "",
    kind: groups.kind === "implementation" ? "implementation" : "investigation",
  } satisfies { readonly key: string; readonly kind: WorkRequestKind };
};

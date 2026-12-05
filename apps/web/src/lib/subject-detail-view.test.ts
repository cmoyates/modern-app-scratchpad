import type { AssessmentSummary } from "@repo/domain/assessment-library";
import type { Attempt, AttemptStatus } from "@repo/domain/attempts";
import type { Subject } from "@repo/domain/subjects";
import { describe, expect, it } from "vitest";

import {
  attemptLink,
  attemptRows,
  changeFailureMessage,
  readEditForm,
  subjectFailureOf,
  subjectHeader,
} from "./subject-detail-view";

const subjectId = "0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b";

const subject = (overrides: Partial<Subject> = {}) =>
  ({
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    displayName: "Ada",
    id: subjectId,
    reference: "case-1",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  }) satisfies Subject;

const attempt = (id: string, status: AttemptStatus, createdAt: string) =>
  ({
    createdAt,
    definitionId: "def-1",
    definitionVersion: 1,
    endedAt: null,
    id,
    sessionId: null,
    startedAt: null,
    status,
    subjectId,
    updatedAt: createdAt,
  }) satisfies Attempt;

const library = [
  { id: "def-1", latestVersion: 1, questionCount: 2, title: "Reading check" },
] satisfies readonly AssessmentSummary[];

describe("subjectHeader", () => {
  it("carries the name and reference of an active subject", () => {
    expect(subjectHeader(subject())).toEqual({
      isArchived: false,
      name: "Ada",
      reference: "case-1",
    });
  });

  it("marks an archived subject, and keeps a missing reference null", () => {
    expect(
      subjectHeader(
        subject({ archivedAt: "2026-02-01T00:00:00.000Z", reference: null })
      )
    ).toEqual({ isArchived: true, name: "Ada", reference: null });
  });
});

describe("attemptLink", () => {
  it.each([
    ["completed", "results", "View results"],
    ["incomplete", "results", "View results"],
    ["discarded", "results", "View results"],
    ["created", "session", "Start session"],
    ["live", "session", "Resume session"],
  ] as const)("%s attempts link to %s as %s", (status, to, label) => {
    expect(attemptLink(status)).toEqual({ label, to });
  });
});

describe("attemptRows", () => {
  it("orders newest first and takes titles by definition id", () => {
    const rows = attemptRows(
      [
        attempt("a", "completed", "2026-01-01T00:00:00.000Z"),
        attempt("b", "live", "2026-03-01T00:00:00.000Z"),
        attempt("c", "created", "2026-02-01T00:00:00.000Z"),
      ],
      library
    );

    expect(rows.map((row) => row.id)).toEqual(["b", "c", "a"]);
    expect(rows.every((row) => row.title === "Reading check")).toBe(true);
    expect(rows[0]).toMatchObject({
      link: { label: "Resume session", to: "session" },
      statusLabel: "Live",
    });
    expect(rows[2]).toMatchObject({
      link: { label: "View results", to: "results" },
      statusLabel: "Completed",
    });
  });

  it("keeps an attempt whose definition isn't in the library", () => {
    const [row] = attemptRows(
      [attempt("a", "created", "2026-01-01T00:00:00.000Z")],
      []
    );

    expect(row?.title).toBe("Unknown assessment");
  });

  it("labels a discarded attempt that never started Cancelled, with no link", () => {
    const [row] = attemptRows(
      [attempt("a", "discarded", "2026-01-01T00:00:00.000Z")],
      library
    );

    expect(row).toMatchObject({
      canCancel: false,
      link: null,
      statusLabel: "Cancelled",
    });
  });

  it("keeps a discarded attempt that started as Discarded, with results", () => {
    const [row] = attemptRows(
      [
        {
          ...attempt("a", "discarded", "2026-01-01T00:00:00.000Z"),
          endedAt: "2026-01-01T01:00:00.000Z",
          startedAt: "2026-01-01T00:30:00.000Z",
        },
      ],
      library
    );

    expect(row).toMatchObject({
      link: { label: "View results", to: "results" },
      statusLabel: "Discarded",
    });
  });

  it("offers cancelling only on a created attempt", () => {
    const rows = attemptRows(
      [
        attempt("a", "created", "2026-01-01T00:00:00.000Z"),
        attempt("b", "live", "2026-01-02T00:00:00.000Z"),
        attempt("c", "completed", "2026-01-03T00:00:00.000Z"),
      ],
      library
    );

    expect(rows.map((row) => [row.id, row.canCancel])).toEqual([
      ["c", false],
      ["b", false],
      ["a", true],
    ]);
  });

  it("is empty without attempts", () => {
    expect(attemptRows([], library)).toEqual([]);
  });
});

describe("readEditForm", () => {
  it("trims and passes the name and reference", () => {
    expect(
      readEditForm(subjectId, { displayName: " Bo ", reference: " r-2 " })
    ).toEqual({
      _tag: "Valid",
      input: { displayName: "Bo", id: subjectId, reference: "r-2" },
    });
  });

  it("sends null for a cleared reference", () => {
    for (const reference of ["", "   "]) {
      expect(readEditForm(subjectId, { displayName: "Bo", reference })).toEqual(
        {
          _tag: "Valid",
          input: { displayName: "Bo", id: subjectId, reference: null },
        }
      );
    }
  });

  it("refuses a blank name and an overlong reference, each by field", () => {
    expect(
      readEditForm(subjectId, {
        displayName: "  ",
        reference: "x".repeat(101),
      })
    ).toEqual({
      _tag: "Invalid",
      errors: {
        displayName: "Enter a name.",
        reference: "That reference is too long. Shorten it.",
      },
    });
  });
});

describe("subjectFailureOf", () => {
  it("tells not found and signed out apart; anything else is a retry", () => {
    expect(subjectFailureOf("SubjectNotFoundError")).toBe("not-found");
    expect(subjectFailureOf("UnauthorizedError")).toBe("signed-out");
    expect(subjectFailureOf("SubjectsUnavailableError")).toBe("retry");
    expect(subjectFailureOf(undefined)).toBe("retry");
  });
});

describe("changeFailureMessage", () => {
  it("names the cause by tag, with a generic fallback", () => {
    expect(changeFailureMessage("SubjectNotFoundError")).toBe(
      "This subject no longer exists."
    );
    expect(changeFailureMessage("Other")).toContain("connection");
    expect(changeFailureMessage(undefined)).toContain("connection");
  });
});

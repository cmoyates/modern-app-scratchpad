import { describe, expect, it } from "@effect/vitest";
import type { Subject } from "@repo/domain/subjects";

import {
  createFailureMessage,
  emptyMessage,
  isSignedOut,
  listFailureMessage,
  listInput,
  readCreateForm,
  subjectRows,
} from "./subjects-view";

const subject = (overrides: Partial<Subject>) =>
  ({
    archivedAt: null,
    createdAt: "2026-12-05T10:00:00.000Z",
    displayName: "Ada",
    id: "0b1f9d9c-5d1b-4c3a-9a55-6d1f3c0f1a11",
    reference: null,
    updatedAt: "2026-12-05T10:00:00.000Z",
    ...overrides,
  }) satisfies Subject;

describe("listInput", () => {
  it("sends nothing for a blank search with archived hidden", () => {
    expect(listInput("", false)).toStrictEqual({});
    expect(listInput("   ", false)).toStrictEqual({});
  });

  it("trims the search into q", () => {
    expect(listInput("  ada ", false)).toStrictEqual({ q: "ada" });
  });

  it("asks for archived subjects only when the switch is on", () => {
    expect(listInput("", true)).toStrictEqual({ includeArchived: true });
    expect(listInput("ada", true)).toStrictEqual({
      includeArchived: true,
      q: "ada",
    });
  });
});

describe("subjectRows", () => {
  it("keeps the order and marks archived subjects", () => {
    const rows = subjectRows([
      subject({ displayName: "New", id: "a" }),
      subject({
        archivedAt: "2026-12-01T00:00:00.000Z",
        displayName: "Old",
        id: "b",
        reference: "C-9",
      }),
    ]);

    expect(rows).toStrictEqual([
      { id: "a", isArchived: false, name: "New", reference: null },
      { id: "b", isArchived: true, name: "Old", reference: "C-9" },
    ]);
  });
});

describe("emptyMessage", () => {
  it("is null while there are rows", () => {
    expect(emptyMessage(2, "")).toBeNull();
    expect(emptyMessage(1, "ada")).toBeNull();
  });

  it("says no subjects yet when nothing is searched for", () => {
    expect(emptyMessage(0, "")).toBe("No subjects yet");
    expect(emptyMessage(0, "   ")).toBe("No subjects yet");
  });

  it("says no subjects match when a search finds none", () => {
    expect(emptyMessage(0, "zed")).toBe("No subjects match");
  });
});

describe("readCreateForm", () => {
  it("omits a blank reference and trims the name", () => {
    expect(
      readCreateForm({ displayName: "  Ada ", reference: "  " })
    ).toStrictEqual({ _tag: "Valid", input: { displayName: "Ada" } });
  });

  it("keeps a given reference, trimmed", () => {
    expect(
      readCreateForm({ displayName: "Ada", reference: " C-1 " })
    ).toStrictEqual({
      _tag: "Valid",
      input: { displayName: "Ada", reference: "C-1" },
    });
  });

  it("refuses an empty name", () => {
    expect(readCreateForm({ displayName: "   ", reference: "" })).toStrictEqual(
      {
        _tag: "Invalid",
        errors: { displayName: "Enter a name." },
      }
    );
  });

  it("refuses a name that is too long", () => {
    expect(
      readCreateForm({ displayName: "a".repeat(201), reference: "" })
    ).toStrictEqual({
      _tag: "Invalid",
      errors: { displayName: "That name is too long. Shorten it." },
    });
  });

  it("accepts the longest name and reference", () => {
    expect(
      readCreateForm({
        displayName: "a".repeat(200),
        reference: "r".repeat(100),
      })._tag
    ).toBe("Valid");
  });

  it("refuses a reference that is too long and names both fields at once", () => {
    expect(
      readCreateForm({ displayName: "", reference: "r".repeat(101) })
    ).toStrictEqual({
      _tag: "Invalid",
      errors: {
        displayName: "Enter a name.",
        reference: "That reference is too long. Shorten it.",
      },
    });
  });

  it("never puts the typed text in an error message", () => {
    const reading = readCreateForm({
      displayName: "secret-name".repeat(30),
      reference: "secret-ref".repeat(30),
    });

    expect(JSON.stringify(reading)).not.toContain("secret");
  });
});

describe("failure messages", () => {
  it("maps known tags and falls back for the rest", () => {
    expect(createFailureMessage("SubjectsUnavailableError")).toBe(
      "Couldn't add the subject. Try again."
    );
    expect(createFailureMessage("UnauthorizedError")).toBe(
      "Sign in to add subjects."
    );
    expect(createFailureMessage(undefined)).toContain("connection");
    expect(listFailureMessage("SubjectsUnavailableError")).toBe(
      "Subjects are unavailable right now."
    );
    expect(listFailureMessage("RpcClientError")).toContain("connection");
  });

  it("knows a signed-out failure", () => {
    expect(isSignedOut("UnauthorizedError")).toBe(true);
    expect(isSignedOut("SubjectsUnavailableError")).toBe(false);
    expect(isSignedOut(undefined)).toBe(false);
  });
});

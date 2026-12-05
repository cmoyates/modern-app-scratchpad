import type { AssessmentSummary } from "@repo/domain/assessment-library";
import { describe, expect, it } from "vitest";

import {
  cancelAttemptFailureMessage,
  createAttemptFailureMessage,
  createAttemptInput,
  newAttemptAvailability,
} from "./new-attempt-view";

const subjectId = "0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b";

const library = [
  { id: "def-1", latestVersion: 3, questionCount: 2, title: "Reading check" },
  { id: "def-2", latestVersion: 1, questionCount: 5, title: "Maths check" },
] satisfies readonly AssessmentSummary[];

describe("newAttemptAvailability", () => {
  it("is enabled for an active subject", () => {
    expect(newAttemptAvailability(false)).toEqual({
      isDisabled: false,
      note: null,
    });
  });

  it("is disabled with a note for an archived subject", () => {
    const availability = newAttemptAvailability(true);

    expect(availability.isDisabled).toBe(true);
    expect(availability.note).toContain("Restore");
  });
});

describe("createAttemptInput", () => {
  it("pins the chosen assessment's newest version", () => {
    expect(createAttemptInput(subjectId, library, "def-1")).toEqual({
      definitionId: "def-1",
      definitionVersion: 3,
      subjectId,
    });
  });

  it("is null for no choice or one that isn't in the library", () => {
    expect(createAttemptInput(subjectId, library, "")).toBeNull();
    expect(createAttemptInput(subjectId, library, "gone")).toBeNull();
  });
});

describe("createAttemptFailureMessage", () => {
  it.each([
    ["SubjectArchivedError", "This subject is archived"],
    ["SubjectNotFoundError", "This subject no longer exists."],
    ["AssessmentNotFoundError", "That assessment is no longer available"],
    ["AttemptsUnavailableError", "Couldn't create the attempt. Try again."],
    ["UnauthorizedError", "Sign in to start an attempt."],
  ])("names %s", (tag, text) => {
    expect(createAttemptFailureMessage(tag)).toContain(text);
  });

  it("falls back to a connection message", () => {
    expect(createAttemptFailureMessage("Other")).toContain("connection");
    expect(createAttemptFailureMessage(undefined)).toContain("connection");
  });
});

describe("cancelAttemptFailureMessage", () => {
  it.each([
    ["AttemptNotFoundError", "This attempt no longer exists."],
    ["AttemptTransitionRejectedError", "already started"],
    ["AttemptsUnavailableError", "Couldn't cancel the attempt. Try again."],
    ["UnauthorizedError", "Sign in to cancel this attempt."],
  ])("names %s", (tag, text) => {
    expect(cancelAttemptFailureMessage(tag)).toContain(text);
  });

  it("falls back to a connection message", () => {
    expect(cancelAttemptFailureMessage("Other")).toContain("connection");
    expect(cancelAttemptFailureMessage(undefined)).toContain("connection");
  });
});

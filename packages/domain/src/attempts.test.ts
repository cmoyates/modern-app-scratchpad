import { describe, expect, test } from "bun:test";

import { AttemptStatusSchema, canTransition } from "./attempts";

const statuses = AttemptStatusSchema.literals;
const finalStatuses = ["completed", "incomplete", "discarded"] as const;

describe("attempt status transitions", () => {
  test("the allowed moves, and nothing else", () => {
    const allowed = statuses.flatMap((from) =>
      statuses
        .filter((to) => canTransition(from, to))
        .map((to) => `${from}→${to}`)
    );

    expect(allowed).toEqual([
      "created→live",
      "created→discarded",
      "live→completed",
      "live→incomplete",
      "live→discarded",
    ]);
  });

  test("final states never move, not even back to live", () => {
    for (const from of finalStatuses) {
      expect(statuses.some((to) => canTransition(from, to))).toBe(false);
    }
  });

  test("a status never moves to itself", () => {
    expect(statuses.some((status) => canTransition(status, status))).toBe(
      false
    );
  });
});

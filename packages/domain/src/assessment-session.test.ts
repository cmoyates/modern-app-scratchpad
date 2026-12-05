import { Result, Schema } from "effect";
import { describe, expect, test } from "vitest";

import {
  AssessmentEventSchema,
  ViewerViewSchema,
  decide,
  evolve,
  initialState,
  presenterView,
  replay,
  viewerView,
} from "./assessment-session";
import type {
  ActorRole,
  AssessmentCommand,
  AssessmentDefinition,
  AssessmentEvent,
  AssessmentState,
} from "./assessment-session";

const definition: AssessmentDefinition = {
  id: "def-sample",
  options: { viewerFeedback: "selection" },
  questions: [
    {
      _tag: "ImageHotspot",
      adminNotes: "SECRET-NOTE-q1",
      correctRegionId: "q1-dog",
      id: "q1",
      regions: [
        { id: "q1-cat", rect: { height: 1, width: 0.5, x: 0, y: 0 } },
        { id: "q1-dog", rect: { height: 1, width: 0.5, x: 0.5, y: 0 } },
      ],
      stimulus: { assetId: "asset-1" },
    },
    {
      _tag: "ImageHotspot",
      correctRegionId: "q2-ball",
      id: "q2",
      regions: [
        { id: "q2-ball", rect: { height: 0.2, width: 0.2, x: 0.4, y: 0.4 } },
      ],
      stimulus: { assetId: "asset-2" },
    },
  ],
  version: 1,
};

const left = { x: 0.1, y: 0.5 };
const right = { x: 0.9, y: 0.5 };

let commandCounter = 0;

const nextCommandId = () => {
  commandCounter += 1;

  return `cmd-${commandCounter}`;
};

const tapCommand = (questionId: string, point = left) => {
  const command: AssessmentCommand = {
    _tag: "Tap",
    commandId: nextCommandId(),
    point,
    questionId,
  };

  return command;
};

const nextCommand = (questionId: string) => {
  const command: AssessmentCommand = {
    _tag: "Next",
    commandId: nextCommandId(),
    questionId,
  };

  return command;
};

const previousCommand = (questionId: string) => {
  const command: AssessmentCommand = {
    _tag: "Previous",
    commandId: nextCommandId(),
    questionId,
  };

  return command;
};

const endCommand = (tag: "SaveAndExit" | "ExitWithoutSaving" | "Expire") => {
  const command: AssessmentCommand = { _tag: tag, commandId: nextCommandId() };

  return command;
};

interface Run {
  readonly events: readonly AssessmentEvent[];
  readonly state: AssessmentState;
}

// Applies commands in order, failing the test on any rejection.
const run = (
  steps: readonly (readonly [AssessmentCommand, ActorRole])[],
  start?: Run
) => {
  let state = start?.state ?? initialState(definition);
  const events = [...(start?.events ?? [])];

  for (const [command, actor] of steps) {
    const emitted = Result.getOrThrow(decide(state, command, actor, 1000));

    for (const event of emitted) {
      state = evolve(state, event);
    }

    events.push(...emitted);
  }

  const result: Run = { events, state };

  return result;
};

const rejectionOf = (
  state: AssessmentState,
  command: AssessmentCommand,
  actor: ActorRole
) => {
  const result = decide(state, command, actor, 1000);

  return Result.isFailure(result) ? result.failure.reason : undefined;
};

describe("taps", () => {
  test("a tap is the answer at once; the machine picks the region", () => {
    const { state } = run([[tapCommand("q1", right), "viewer"]]);

    expect(presenterView(state).answer).toMatchObject({
      by: "viewer",
      point: right,
      regionId: "q1-dog",
    });
  });

  test("either role replaces the answer; every tap is kept with provenance", () => {
    const { state } = run([
      [tapCommand("q1", left), "viewer"],
      [tapCommand("q1", right), "presenter"],
      [tapCommand("q1", left), "viewer"],
    ]);

    const view = presenterView(state);

    expect(view.taps.map((entry) => [entry.by, entry.regionId])).toEqual([
      ["viewer", "q1-cat"],
      ["presenter", "q1-dog"],
      ["viewer", "q1-cat"],
    ]);
    expect(view.answer?.regionId).toBe("q1-cat");
  });

  test("the presenter sees the current question's taps only, and which questions have answers", () => {
    const { state } = run([
      [tapCommand("q1", left), "viewer"],
      [nextCommand("q1"), "presenter"],
      [tapCommand("q2", { x: 0.5, y: 0.5 }), "viewer"],
    ]);

    const view = presenterView(state);

    expect(view.taps.map((entry) => entry.questionId)).toEqual(["q2"]);
    expect(view.answeredQuestionIds).toEqual(["q1", "q2"]);
  });

  test("a tap outside every region is a valid 'no target' answer", () => {
    const { state } = run([
      [nextCommand("q1"), "presenter"],
      [tapCommand("q2", { x: 0.05, y: 0.05 }), "viewer"],
    ]);

    expect(presenterView(state).answer?.regionId).toBeNull();
  });

  test("a tap on a question that's no longer current is rejected", () => {
    const { state } = run([[nextCommand("q1"), "presenter"]]);

    expect(rejectionOf(state, tapCommand("q1"), "viewer")).toBe(
      "stale_question"
    );
  });

  test("the system can't tap", () => {
    expect(
      rejectionOf(initialState(definition), tapCommand("q1"), "system")
    ).toBe("not_permitted");
  });
});

describe("progression", () => {
  test("the presenter goes back, and the earlier answer stays replaceable", () => {
    const { state } = run([
      [tapCommand("q1", left), "viewer"],
      [nextCommand("q1"), "presenter"],
      [previousCommand("q2"), "presenter"],
      [tapCommand("q1", right), "viewer"],
    ]);

    expect(state.currentQuestionIndex).toBe(0);
    expect(presenterView(state).answer?.regionId).toBe("q1-dog");
  });

  test("previous on the first question is rejected", () => {
    expect(
      rejectionOf(initialState(definition), previousCommand("q1"), "presenter")
    ).toBe("no_previous_question");
  });

  test("tapping the last question doesn't complete; advancing past it does", () => {
    const onLast = run([
      [nextCommand("q1"), "presenter"],
      [tapCommand("q2"), "viewer"],
    ]);

    expect(onLast.state.status).toBe("active");

    const back = run([[previousCommand("q2"), "presenter"]], onLast);

    expect(back.state.currentQuestionIndex).toBe(0);

    const done = run(
      [
        [nextCommand("q1"), "presenter"],
        [nextCommand("q2"), "presenter"],
      ],
      back
    );

    expect(done.state.status).toBe("completed");
  });

  test("a double-clicked Next from a stale screen doesn't skip a question", () => {
    const { state } = run([[nextCommand("q1"), "presenter"]]);

    expect(rejectionOf(state, nextCommand("q1"), "presenter")).toBe(
      "stale_question"
    );
  });
});

describe("permissions", () => {
  const presenterOnly: readonly (() => AssessmentCommand)[] = [
    () => nextCommand("q1"),
    () => previousCommand("q1"),
    () => endCommand("SaveAndExit"),
    () => endCommand("ExitWithoutSaving"),
  ];

  test.each(["viewer", "system"] as const)(
    "%s can't navigate or end the session",
    (actor) => {
      for (const makeCommand of presenterOnly) {
        expect(
          rejectionOf(initialState(definition), makeCommand(), actor)
        ).toBe("not_permitted");
      }
    }
  );

  test.each(["presenter", "viewer"] as const)("%s can't expire", (actor) => {
    expect(
      rejectionOf(initialState(definition), endCommand("Expire"), actor)
    ).toBe("not_permitted");
  });
});

describe("endings", () => {
  test.each([
    ["SaveAndExit", "presenter", "saved_incomplete"],
    ["ExitWithoutSaving", "presenter", "discarded"],
    ["Expire", "system", "expired_incomplete"],
  ] as const)("%s by %s → %s", (tag, actor, outcome) => {
    const { state } = run([[endCommand(tag), actor]]);

    expect(state.status).toBe(outcome);
  });

  test("after any ending, every command is rejected, system ones included", () => {
    for (const [tag, actor] of [
      ["SaveAndExit", "presenter"],
      ["ExitWithoutSaving", "presenter"],
      ["Expire", "system"],
    ] as const) {
      const { state } = run([[endCommand(tag), actor]]);

      expect(rejectionOf(state, tapCommand("q1"), "viewer")).toBe(
        "session_ended"
      );
      expect(rejectionOf(state, nextCommand("q1"), "presenter")).toBe(
        "session_ended"
      );
      expect(rejectionOf(state, endCommand("Expire"), "system")).toBe(
        "session_ended"
      );
    }
  });

  test("completion also rejects further commands", () => {
    const { state } = run([
      [nextCommand("q1"), "presenter"],
      [nextCommand("q2"), "presenter"],
    ]);

    expect(rejectionOf(state, tapCommand("q2"), "viewer")).toBe(
      "session_ended"
    );
  });
});

describe("idempotency", () => {
  test("a duplicate command is acknowledged with no new events", () => {
    const command = tapCommand("q1");
    const { state } = run([[command, "viewer"]]);

    expect(Result.getOrThrow(decide(state, command, "viewer", 2000))).toEqual(
      []
    );
  });

  test("a duplicate arriving after the state moved on is still acknowledged", () => {
    const command = tapCommand("q1");

    const { state } = run([
      [command, "viewer"],
      [nextCommand("q1"), "presenter"],
    ]);

    expect(Result.getOrThrow(decide(state, command, "viewer", 2000))).toEqual(
      []
    );
  });

  test("a retry of the ending command is acknowledged, not rejected", () => {
    const command = endCommand("SaveAndExit");
    const { state } = run([[command, "presenter"]]);

    expect(
      Result.getOrThrow(decide(state, command, "presenter", 2000))
    ).toEqual([]);
  });
});

describe("event sourcing", () => {
  test("replaying stored events reproduces the state", () => {
    const { events, state } = run([
      [tapCommand("q1", left), "viewer"],
      [tapCommand("q1", right), "presenter"],
      [nextCommand("q1"), "presenter"],
      [tapCommand("q2"), "viewer"],
      [previousCommand("q2"), "presenter"],
      [endCommand("SaveAndExit"), "presenter"],
    ]);

    const encoded = Schema.encodeSync(Schema.Array(AssessmentEventSchema))(
      events
    );

    const decoded = Schema.decodeUnknownSync(
      Schema.Array(AssessmentEventSchema)
      // As stored: JSON text in the session object's SQLite.
      // oxlint-disable-next-line unicorn/prefer-structured-clone -- simulates JSON storage, not a clone
    )(JSON.parse(JSON.stringify(encoded)));

    const replayed = replay(definition, decoded);

    expect(replayed).toEqual(state);
    expect(replayed.revision).toBe(events.length);
  });
});

describe("viewer projection", () => {
  const presenterOnlyValues = [
    "SECRET-NOTE-q1",
    "q1-dog",
    "q1-cat",
    "adminNotes",
    "correctRegionId",
    "taps",
    "point",
  ];

  test("never contains presenter-only keys or values", () => {
    const { state } = run([
      [tapCommand("q1", right), "viewer"],
      [tapCommand("q1", left), "presenter"],
    ]);

    const wire = JSON.stringify(
      Schema.encodeSync(ViewerViewSchema)(viewerView(state))
    );

    for (const secret of presenterOnlyValues) {
      expect(wire).not.toContain(secret);
    }
  });

  test("shows the selected region as an index, in drawing order", () => {
    const { state } = run([[tapCommand("q1", right), "viewer"]]);
    const view = viewerView(state);

    expect(view.question.id).toBe("q1");
    expect(view.question.regions).toHaveLength(2);
    expect(view.selectedRegionIndex).toBe(1);
  });

  test("no target or no feedback → nothing selected", () => {
    const noTarget = run([
      [nextCommand("q1"), "presenter"],
      [tapCommand("q2", { x: 0.05, y: 0.05 }), "viewer"],
    ]);

    expect(viewerView(noTarget.state).selectedRegionIndex).toBeNull();

    const quiet: AssessmentDefinition = {
      ...definition,
      options: { viewerFeedback: "none" },
    };

    const quietRun = run([[tapCommand("q1", right), "viewer"]], {
      events: [],
      state: initialState(quiet),
    });

    expect(viewerView(quietRun.state).selectedRegionIndex).toBeNull();
  });
});

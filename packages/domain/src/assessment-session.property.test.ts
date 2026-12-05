// Properties of the session state machine over random command streams: who
// sent what, in what order, with repeats, stale screens and misses. The
// streams are generated from Schemas (`it.prop`), with ids drawn from small
// sets so repeats and stale questions are common, not rare.
import { describe, expect, it } from "@effect/vitest";
import { Option, Result, Schema } from "effect";

import {
  AssessmentEventSchema,
  ViewerFeedbackSchema,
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
import { attemptResultsOf } from "./attempt-results";

// Three questions: q1 has admin notes and overlapping regions, q3 has no
// single correct region. Regions leave gaps, so some taps miss.
const definitionWith = (viewerFeedback: typeof ViewerFeedbackSchema.Type) => {
  const definition: AssessmentDefinition = {
    id: "def-property",
    options: { viewerFeedback },
    questions: [
      {
        _tag: "ImageHotspot",
        adminNotes: "SECRET-NOTE-q1",
        correctRegionId: "region-q1-dog",
        id: "q1",
        regions: [
          {
            id: "region-q1-cat",
            rect: { height: 0.6, width: 0.6, x: 0, y: 0 },
          },
          {
            id: "region-q1-dog",
            rect: { height: 0.6, width: 0.6, x: 0.3, y: 0.3 },
          },
        ],
        stimulus: { assetId: "asset-1" },
      },
      {
        _tag: "ImageHotspot",
        correctRegionId: "region-q2-ball",
        id: "q2",
        regions: [
          {
            id: "region-q2-ball",
            rect: { height: 0.4, width: 0.4, x: 0, y: 0 },
          },
          {
            id: "region-q2-cup",
            rect: { height: 0.4, width: 0.4, x: 0.6, y: 0.6 },
          },
        ],
        stimulus: { assetId: "asset-2" },
      },
      {
        _tag: "ImageHotspot",
        id: "q3",
        regions: [
          { id: "region-q3-sun", rect: { height: 0.5, width: 1, x: 0, y: 0 } },
        ],
        stimulus: { assetId: "asset-3" },
      },
    ],
    version: 1,
  };

  return definition;
};

const regionIds = (definition: AssessmentDefinition) =>
  definition.questions.flatMap((question) =>
    question.regions.map((region) => region.id)
  );

// --- Generators --------------------------------------------------------------

// A step is generated as table indices and resolved against the state it
// lands on (`toCommand`), so it can aim at the question on screen. Uniform
// picks over commands, actors and question ids almost never get past q1
// (measured: 970 of 1,000 streams stayed on q1, none completed). The tables
// weight the draw: mostly the presenter, mostly taps and navigation, mostly
// the question on screen, with endings rare.
const actors = [
  "presenter",
  "presenter",
  "presenter",
  "viewer",
  "viewer",
  "system",
] as const satisfies readonly ActorRole[];

const kinds = [
  "Tap",
  "Tap",
  "Tap",
  "Tap",
  "Tap",
  "Tap",
  "Tap",
  "Tap",
  "Tap",
  "Tap",
  "Tap",
  "Tap",
  "Next",
  "Next",
  "Next",
  "Next",
  "Next",
  "Next",
  "Next",
  "Next",
  "Next",
  "Next",
  "Previous",
  "Previous",
  "Previous",
  "Previous",
  "Previous",
  "SaveAndExit",
  "ExitWithoutSaving",
  "Expire",
] as const satisfies readonly AssessmentCommand["_tag"][];

// Which question a Tap/Next/Previous names: the one on screen, another real
// one (stale), or one that doesn't exist.
const targets = [
  "current",
  "current",
  "current",
  "current",
  "other",
  "gone",
] as const;

const indexInto = (table: readonly unknown[]) =>
  Schema.Int.check(Schema.isBetween({ maximum: table.length - 1, minimum: 0 }));

// No -0: JSON writes it as 0, so a stored tap would replay as 0 and the
// states would differ only in the sign of a zero that hits the same region
// (pinned by the example test below).
const UnitSchema = Schema.Finite.check(
  Schema.isBetween({ maximum: 1, minimum: 0 }),
  Schema.makeFilter((unit) => !Object.is(unit, -0) || "no negative zero")
);

const StepSchema = Schema.Struct({
  actor: indexInto(actors),
  // `c0`..`c23`: repeats happen, but not so often that nothing moves.
  commandNumber: Schema.Int.check(
    Schema.isBetween({ maximum: 23, minimum: 0 })
  ),
  // Milliseconds since the previous command.
  elapsed: Schema.Int.check(Schema.isBetween({ maximum: 60_000, minimum: 0 })),
  kind: indexInto(kinds),
  point: Schema.Struct({ x: UnitSchema, y: UnitSchema }),
  target: indexInto(targets),
});

type Step = typeof StepSchema.Type;

// Generated arrays skew toward their minimum length (here, every stream
// came out at it), so the minimum is what sets depth. At 25 steps, of 1,000 streams: 30% reach q3, 10% complete, 68
// answers have no correct region, 268 `Previous` are accepted.
const StepsSchema = Schema.Array(StepSchema).check(
  Schema.isBetweenLength(25, 60)
);

const session = {
  feedback: ViewerFeedbackSchema,
  steps: StepsSchema,
};

const pick = <A>(table: readonly A[], index: number) => {
  const value = table[index];

  if (value === undefined) {
    throw new Error(`index ${index} outside a table of ${table.length}`);
  }

  return value;
};

const toCommand = (state: AssessmentState, step: Step) => {
  const { questions } = state.definition;
  const onScreen = state.currentQuestionIndex;
  const target = pick(targets, step.target);
  const commandId = `c${step.commandNumber}`;

  const questionId =
    target === "gone"
      ? "q-gone"
      : pick(
          questions,
          target === "current" ? onScreen : (onScreen + 1) % questions.length
        ).id;

  const kind = pick(kinds, step.kind);

  if (kind === "Tap") {
    const tap: AssessmentCommand = {
      _tag: kind,
      commandId,
      point: step.point,
      questionId,
    };

    return tap;
  }

  if (kind === "Next" || kind === "Previous") {
    const move: AssessmentCommand = { _tag: kind, commandId, questionId };

    return move;
  }

  const ending: AssessmentCommand = { _tag: kind, commandId };

  return ending;
};

// --- The fold ----------------------------------------------------------------

interface Decided {
  readonly actor: ActorRole;
  readonly before: AssessmentState;
  readonly command: AssessmentCommand;
  readonly decision: ReturnType<typeof decide>;
}

const run = (definition: AssessmentDefinition, steps: readonly Step[]) => {
  let state = initialState(definition);
  let now = 1_800_000_000_000;
  const events: AssessmentEvent[] = [];
  const decided: Decided[] = [];

  for (const step of steps) {
    now += step.elapsed;
    const actor = pick(actors, step.actor);
    const command = toCommand(state, step);
    const decision = decide(state, command, actor, now);
    decided.push({ actor, before: state, command, decision });

    if (Result.isSuccess(decision)) {
      for (const event of decision.success) {
        state = evolve(state, event);
        events.push(event);
      }
    }
  }

  return { decided, events, state };
};

const EventsJson = Schema.fromJsonString(Schema.Array(AssessmentEventSchema));
const encodeEvents = Schema.encodeSync(EventsJson);
const decodeEvents = Schema.decodeSync(EventsJson);
const ViewerViewJson = Schema.fromJsonString(ViewerViewSchema);
const encodeViewerView = Schema.encodeSync(ViewerViewJson);
const decodeViewerView = Schema.decodeSync(ViewerViewJson);

const rejection = (decision: ReturnType<typeof decide>) =>
  Result.isFailure(decision) ? decision.failure.reason : undefined;

// --- Properties --------------------------------------------------------------

// What each actor's accepted commands may produce: the viewer only its own
// taps, the system only an expiry, the presenter anything but an expiry.
const mayCause: Record<ActorRole, (event: AssessmentEvent) => boolean> = {
  presenter: (event) =>
    event._tag === "TapRecorded"
      ? event.by === "presenter"
      : event._tag !== "SessionEnded" || event.outcome !== "expired_incomplete",
  system: (event) =>
    event._tag === "SessionEnded" && event.outcome === "expired_incomplete",
  viewer: (event) => event._tag === "TapRecorded" && event.by === "viewer",
};

describe("session state machine, over random command streams", () => {
  it.prop(
    "replaying the stored events (through JSON) rebuilds the same state",
    session,
    ({ feedback, steps }) => {
      const definition = definitionWith(feedback);
      const { events, state } = run(definition, steps);

      expect(replay(definition, decodeEvents(encodeEvents(events)))).toEqual(
        state
      );
      expect(state.revision).toBe(events.length);
      expect(state.appliedCommandIds).toEqual(
        new Set(events.map((event) => event.commandId))
      );
    }
  );

  it.prop(
    "a command id that already applied is acknowledged with no new events",
    session,
    ({ feedback, steps }) => {
      const { decided, state } = run(definitionWith(feedback), steps);

      for (const { before, command, decision } of decided) {
        if (before.appliedCommandIds.has(command.commandId)) {
          expect(decision).toEqual(Result.succeed([]));
        }
      }

      // Every applied command, retried at the end, by anyone: still nothing.
      for (const { actor, command } of decided) {
        if (state.appliedCommandIds.has(command.commandId)) {
          expect(decide(state, command, actor, 0)).toEqual(Result.succeed([]));
        }
      }
    }
  );

  it.prop(
    "once ended, a session stays ended and refuses every new command",
    session,
    ({ feedback, steps }) => {
      const { decided, events } = run(definitionWith(feedback), steps);
      const endings = events.filter((event) => event._tag === "SessionEnded");

      expect(endings.length).toBeLessThanOrEqual(1);

      if (endings.length === 1) {
        expect(events.at(-1)?._tag).toBe("SessionEnded");
      }

      for (const { before, command, decision } of decided) {
        if (
          before.status !== "active" &&
          !before.appliedCommandIds.has(command.commandId)
        ) {
          expect(rejection(decision)).toBe("session_ended");
        }
      }
    }
  );

  it.prop(
    "each role only causes what it may: viewer taps, system expiry",
    session,
    ({ feedback, steps }) => {
      const { decided } = run(definitionWith(feedback), steps);

      const caused = decided.flatMap(({ actor, decision }) =>
        Result.isSuccess(decision)
          ? decision.success.map((event) => ({ actor, event }))
          : []
      );

      expect(
        caused.filter(({ actor, event }) => !mayCause[actor](event))
      ).toEqual([]);
    }
  );

  it.prop(
    "the viewer's view never carries the answer, region ids or admin notes",
    session,
    ({ feedback, steps }) => {
      const definition = definitionWith(feedback);
      const { decided, state } = run(definition, steps);
      const secrets = [...regionIds(definition), "SECRET-NOTE"];

      for (const reached of [...decided.map(({ before }) => before), state]) {
        const view = viewerView(reached);
        const json = encodeViewerView(view);

        for (const secret of secrets) {
          expect(json).not.toContain(secret);
        }

        expect(decodeViewerView(json)).toEqual(view);
        // The presenter's view of the same state is well-formed too.
        expect(presenterView(reached).questionIndex).toBe(
          reached.currentQuestionIndex
        );

        if (feedback === "none") {
          expect(view.selectedRegionIndex).toBeNull();
        }
      }
    }
  );

  it.prop(
    "results: none while active; discarded keeps nothing; otherwise every tap in order and the latest tap per question, scored",
    session,
    ({ feedback, steps }) => {
      const definition = definitionWith(feedback);
      const { state } = run(definition, steps);

      const results = attemptResultsOf(state, {
        attemptId: "attempt-1",
        sessionId: "session-1",
      });

      expect(Option.isNone(results)).toBe(state.status === "active");

      if (Option.isNone(results)) {
        return;
      }

      const { answers, taps } = results.value;

      if (state.status === "discarded") {
        expect({ answers, taps }).toEqual({ answers: [], taps: [] });

        return;
      }

      expect(taps.map((tap) => tap.ordinal)).toEqual(
        state.taps.map((_tap, index) => index)
      );
      expect(taps.map((tap) => tap.commandId)).toEqual(
        state.taps.map((tap) => tap.commandId)
      );

      const answered = definition.questions.filter((question) =>
        state.taps.some((tap) => tap.questionId === question.id)
      );

      expect(answers.map((answer) => answer.questionId)).toEqual(
        answered.map((question) => question.id)
      );

      // A later tap on the same question overwrites the earlier entry.
      const latestTaps = new Map(
        state.taps.map((tap) => [tap.questionId, tap])
      );

      for (const answer of answers) {
        const question = definition.questions[answer.questionIndex];
        const latest = latestTaps.get(answer.questionId);

        expect(question?.id).toBe(answer.questionId);
        expect(answer.commandId).toBe(latest?.commandId);
        expect(answer.regionId).toBe(latest?.regionId);
        expect(answer.correct).toBe(
          question?.correctRegionId === undefined
            ? null
            : answer.regionId === question.correctRegionId
        );
      }
    }
  );
});

// Why the generator leaves out -0: the one place a stored session can differ
// from the live one. JSON writes -0 as 0; the tap lands in the same region.
describe("a tap at -0", () => {
  it("replays as 0, with the same region", () => {
    const definition = definitionWith("selection");
    const { state } = run(definition, []);

    const decision = decide(
      state,
      {
        _tag: "Tap",
        commandId: "c-zero",
        point: { x: -0, y: 0 },
        questionId: "q1",
      },
      "viewer",
      1
    );

    expect(Result.isSuccess(decision)).toBe(true);

    const events = Result.getOrThrow(decision);
    let live = state;

    for (const event of events) {
      live = evolve(live, event);
    }

    const replayed = replay(definition, decodeEvents(encodeEvents(events)));

    expect(Object.is(live.taps[0]?.point.x, -0)).toBe(true);
    expect(Object.is(replayed.taps[0]?.point.x, 0)).toBe(true);
    expect(replayed.taps[0]?.regionId).toBe(live.taps[0]?.regionId);
    expect(viewerView(replayed)).toEqual(viewerView(live));
  });
});

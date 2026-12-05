// One live session's authority (#28): runs the #26 state machine over the
// events in the session's SQLite, and keeps the replayed state in memory while
// the object is awake. Transport-free: the Durable Object (`session-room.ts`)
// turns sockets into calls here, and tests drive it on a test object's storage.
//
// "Accepted" means committed: an event row is written before any reply or
// push. One command is one synchronous critical section (see `SessionSql`).
import type { SessionRole } from "@repo/contracts/session-socket";
import {
  AssessmentDefinitionSchema,
  AssessmentEventSchema,
  decide,
  evolve,
  presenterView,
  replay,
  viewerView,
} from "@repo/domain/assessment-session";
import type {
  ActorRole,
  AssessmentCommand,
  AssessmentDefinition,
  AssessmentState,
} from "@repo/domain/assessment-session";
import { attemptResultsOf } from "@repo/domain/attempt-results";
import type { AttemptResults } from "@repo/domain/attempt-results";
import type { AssessmentRejectionReason } from "@repo/domain/errors/assessment-command-rejected-error";
import type { Option } from "effect";
import { Clock, Context, Effect, Layer, Result, Schema } from "effect";

import { SessionAttemptMismatchError } from "./session-attempt-mismatch-error";
import { SessionNotInitializedError } from "./session-not-initialized-error";
import { SessionSql } from "./session-sql";

type SessionCommandOutcome =
  | {
      readonly _tag: "Accepted";
      readonly commandId: string;
      readonly revision: number;
      // False for a retry of a command already applied: no new events, so no
      // new views to push.
      readonly changed: boolean;
    }
  | {
      readonly _tag: "Rejected";
      readonly commandId: string;
      readonly reason: AssessmentRejectionReason;
    };

type SessionRoleView =
  | {
      readonly _tag: "PresenterView";
      readonly view: ReturnType<typeof presenterView>;
    }
  | {
      readonly _tag: "ViewerView";
      readonly view: ReturnType<typeof viewerView>;
    };

const DefinitionJson = Schema.fromJsonString(AssessmentDefinitionSchema);
const EventJson = Schema.fromJsonString(AssessmentEventSchema);

// Rows were written by this code from typed values: a row that doesn't decode
// is corrupt storage, a defect.
// The one `session` row: who the session is for, and what it runs.
const decodeSessionRow = Schema.decodeUnknownSync(
  Schema.Struct({
    attempt_id: Schema.String,
    definition: DefinitionJson,
    session_id: Schema.String,
  })
);

const encodeDefinition = Schema.encodeSync(DefinitionJson);
const decodeEvent = Schema.decodeUnknownSync(EventJson);
const encodeEvent = Schema.encodeSync(EventJson);

const viewFor = (state: AssessmentState, role: SessionRole) => {
  const view: SessionRoleView =
    role === "presenter"
      ? { _tag: "PresenterView", view: presenterView(state) }
      : { _tag: "ViewerView", view: viewerView(state) };

  return view;
};

interface SessionIdentity {
  readonly attemptId: string;
  readonly sessionId: string;
}

interface Loaded extends SessionIdentity {
  state: AssessmentState;
}

export class SessionEngine extends Context.Service<
  SessionEngine,
  {
    // Pins the session id, the attempt and its definition. Idempotent for the
    // same session and attempt; true only for the call that pinned them.
    readonly initialize: (
      input: SessionIdentity & { readonly definition: AssessmentDefinition }
    ) => Effect.Effect<boolean, SessionAttemptMismatchError>;
    // The stimulus images this session's assessment shows: the only ones its
    // participants may get URLs for.
    readonly stimulusAssetIds: Effect.Effect<
      ReadonlySet<string>,
      SessionNotInitializedError
    >;
    // Which session this is, as pinned by `initialize`.
    readonly identity: Effect.Effect<
      SessionIdentity,
      SessionNotInitializedError
    >;
    readonly view: (
      role: SessionRole
    ) => Effect.Effect<SessionRoleView, SessionNotInitializedError>;
    // `actor` is the socket's seated role, or `system` for the session's own
    // alarms (#29); never a field of the command.
    readonly handle: (
      actor: ActorRole,
      command: AssessmentCommand
    ) => Effect.Effect<SessionCommandOutcome, SessionNotInitializedError>;
    // What D1 gets once the session has ended (#40); none while it runs.
    readonly results: Effect.Effect<
      Option.Option<AttemptResults>,
      SessionNotInitializedError
    >;
    // Drops the replayed state after the session's rows are deleted
    // (finalization), so the next call reads storage again and finds none.
    readonly forget: Effect.Effect<void>;
  }
>()("@repo/session/SessionEngine") {
  static readonly layer = Layer.effect(
    SessionEngine,
    Effect.gen(function* makeSessionEngine() {
      const sql = yield* SessionSql;

      // Replayed once per activation, on first use; kept current by `handle`.
      let loaded: Loaded | undefined;

      const load = () => {
        if (loaded !== undefined) {
          return loaded;
        }

        const [row] = sql.exec(
          "SELECT session_id, attempt_id, definition FROM session WHERE id = 1"
        );

        if (row === undefined) {
          return;
        }

        const events = sql
          .exec("SELECT body FROM events ORDER BY seq")
          .map((eventRow) => decodeEvent(eventRow.body));

        const session = decodeSessionRow(row);

        loaded = {
          attemptId: session.attempt_id,
          sessionId: session.session_id,
          state: replay(session.definition, events),
        };

        return loaded;
      };

      const requireLoaded = Effect.suspend(() => {
        const current = load();

        return current === undefined
          ? Effect.fail(new SessionNotInitializedError())
          : Effect.succeed(current);
      });

      const initialize = Effect.fnUntraced(function* initialize(
        input: SessionIdentity & { readonly definition: AssessmentDefinition }
      ) {
        const existing = load();

        if (existing !== undefined) {
          return existing.attemptId === input.attemptId &&
            existing.sessionId === input.sessionId
            ? false
            : yield* new SessionAttemptMismatchError();
        }

        sql.exec(
          "INSERT INTO session (id, session_id, attempt_id, definition) VALUES (1, ?, ?, ?)",
          input.sessionId,
          input.attemptId,
          encodeDefinition(input.definition)
        );

        return true;
      });

      const handle = Effect.fnUntraced(function* handle(
        actor: ActorRole,
        command: AssessmentCommand
      ) {
        const session = yield* requireLoaded;
        const now = yield* Clock.currentTimeMillis;

        // Decide, commit, evolve: one synchronous step.
        return yield* Effect.sync(() => {
          const decision = decide(session.state, command, actor, now);

          if (Result.isFailure(decision)) {
            return {
              _tag: "Rejected",
              commandId: command.commandId,
              reason: decision.failure.reason,
            } satisfies SessionCommandOutcome;
          }

          const events = decision.success;

          if (events.length > 0) {
            const firstSeq = session.state.revision + 1;

            sql.transaction(() => {
              for (const [offset, event] of events.entries()) {
                sql.exec(
                  "INSERT INTO events (seq, body) VALUES (?, ?)",
                  firstSeq + offset,
                  encodeEvent(event)
                );
              }
            });

            for (const event of events) {
              session.state = evolve(session.state, event);
            }
          }

          return {
            _tag: "Accepted",
            changed: events.length > 0,
            commandId: command.commandId,
            revision: session.state.revision,
          } satisfies SessionCommandOutcome;
        });
      });

      const results = requireLoaded.pipe(
        Effect.map(({ attemptId, sessionId, state }) =>
          attemptResultsOf(state, { attemptId, sessionId })
        )
      );

      const forget = Effect.sync(() => {
        loaded = undefined;
      });

      return SessionEngine.of({
        forget,
        identity: requireLoaded.pipe(
          Effect.map(({ attemptId, sessionId }) => ({ attemptId, sessionId }))
        ),
        handle,
        initialize,
        results,
        stimulusAssetIds: requireLoaded.pipe(
          Effect.map(
            ({ state }) =>
              new Set(
                state.definition.questions.map(
                  (question) => question.stimulus.assetId
                )
              )
          )
        ),
        view: (role) =>
          requireLoaded.pipe(
            Effect.map((session) => viewFor(session.state, role))
          ),
      });
    })
  );
}

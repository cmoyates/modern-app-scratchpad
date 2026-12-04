// The presenter's live session for an attempt (#30): its credential from
// `startAttemptSession`, the session client over it, and new viewer links.
// Route-local: only the presenter screen imports this. Never call
// `startAttemptSession` from a route loader: a preload on hover would take the
// attempt live.
import { Effect } from "effect";
import { Atom } from "effect/reactivity";

import { AssessorClient } from "./assessor-client";
import { makeSessionAtoms } from "./session-atoms";
import { SessionTransport } from "./session-client";

const runtime = Atom.runtime(SessionTransport.layer);

// Takes the attempt live, or re-enters its session with a fresh credential.
// Refresh it to get a new credential once the old one has expired.
export const startSessionAtom = (attemptId: string) =>
  AssessorClient.query("startAttemptSession", { id: attemptId });

export const presenterSessionAtoms = Atom.family((attemptId: string) =>
  makeSessionAtoms(runtime, (get) =>
    get.result(startSessionAtom(attemptId)).pipe(
      Effect.map((session) => ({
        credential: session.presenterCredential,
        expiresAt: session.expiresAt,
        role: "presenter" as const,
        sessionId: session.sessionId,
      }))
    )
  )
);

// A new viewer link; it revokes the current seat and any older link. The
// invitation stays in this atom's memory only: never in the URL, router
// state, storage or logs.
export const inviteViewerAtom = AssessorClient.mutation("inviteAttemptViewer");

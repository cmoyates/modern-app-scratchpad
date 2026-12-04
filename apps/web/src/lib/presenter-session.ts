// The presenter's live session for an attempt (#30): its credential from
// `startAttemptSession`, the session client over it, and new viewer links.
// Route-local: only the presenter screen imports this. Never call
// `startAttemptSession` from a route loader: a preload on hover would take the
// attempt live.
import { Effect, Layer } from "effect";
import { SecureRandom } from "effect/crypto";
import { Atom } from "effect/reactivity";

import { AssessorClient } from "./assessor-client";
import {
  sessionClientAtom,
  sessionCommandAtom,
  sessionStateAtom,
} from "./session-atoms";
import { SessionTransport } from "./session-client";

const runtime = Atom.runtime(
  Layer.mergeAll(SessionTransport.layer, SecureRandom.layerWebCrypto)
);

// Takes the attempt live, or re-enters its session with a fresh credential.
// Refresh it to get a new credential once the old one has expired.
export const startSessionAtom = (attemptId: string) =>
  AssessorClient.query("startAttemptSession", { id: attemptId });

const presenterClientAtom = Atom.family((attemptId: string) =>
  sessionClientAtom(runtime, (get) =>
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

export const presenterStateAtom = Atom.family((attemptId: string) =>
  sessionStateAtom(runtime, presenterClientAtom(attemptId))
);

export const presenterCommandAtom = Atom.family((attemptId: string) =>
  sessionCommandAtom(runtime, presenterClientAtom(attemptId))
);

// A new viewer link; it revokes the current seat and any older link. The
// invitation stays in this atom's memory only: never in the URL, router
// state, storage or logs.
export const inviteViewerAtom = AssessorClient.mutation("inviteAttemptViewer");

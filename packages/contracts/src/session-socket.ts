// The live session's WebSocket protocol (#28, transport decided by #20): JSON
// text frames, each one message of the unions below. The socket is opened at
// `/api/session/<sessionId>` with the credential offered as a second
// subprotocol (`Sec-WebSocket-Protocol: session.v1, <credential>`), so it never
// appears in a URL; the server selects `session.v1` only.
import {
  AssessmentCommandSchema,
  PresenterViewSchema,
  ViewerViewSchema,
} from "@repo/domain/assessment-session";
import { AssessmentRejectionReasonSchema } from "@repo/domain/errors/assessment-command-rejected-error";
import { Schema } from "effect";

export const sessionSubprotocol = "session.v1";

// Sent as `ping` by the client and answered `pong` by the runtime without
// waking the session object.
export const sessionPing = "ping";
export const sessionPong = "pong";

export const SessionRoleSchema = Schema.Literals(["presenter", "viewer"]);

export type SessionRole = typeof SessionRoleSchema.Type;

// Close codes. 4xxx are the application's own range.
export const sessionCloseCodes = {
  // The credential expired; get a new one.
  credentialExpired: 4401,
  // The seat was given to another browser ("issue a new link").
  credentialRevoked: 4403,
  // The session ended: guests are out for good, and once it is saved, the
  // presenter too.
  sessionEnded: 4410,
} as const;

// SDP offers with many candidates fit comfortably; anything bigger is refused.
const maxSignalLength = 16_384;

// Client → session.
export const SessionClientMessageSchema = Schema.Union([
  // Asks for the current view: on connect and after every reconnect.
  Schema.TaggedStruct("Hello", {}),
  Schema.TaggedStruct("Command", { command: AssessmentCommandSchema }),
  // WebRTC signaling (SDP, ICE), relayed to the other participant as is:
  // never parsed, stored or logged.
  Schema.TaggedStruct("Signal", {
    payload: Schema.String.check(Schema.isMaxLength(maxSignalLength)),
  }),
  // A short-lived URL for a stimulus image of this session's assessment. The
  // session signs it (an `<img>` can't send the credential); any other asset
  // is answered `BadMessage`.
  Schema.TaggedStruct("StimulusRequest", {
    assetId: Schema.String.check(Schema.isMaxLength(128)),
  }),
]);

export type SessionClientMessage = typeof SessionClientMessageSchema.Type;

// An ended session's save to D1 (#40), for the presenter: `saving` until it
// lands, `retrying` once a try has failed (it keeps trying), `saved` just
// before every socket is closed for good (4410).
export const SessionFinalizationSchema = Schema.Literals([
  "saving",
  "retrying",
  "saved",
]);

export type SessionFinalization = typeof SessionFinalizationSchema.Type;

// Session → client. Views carry `revision`: a client keeps the highest one it
// has seen and ignores older ones.
export const SessionServerMessageSchema = Schema.Union([
  Schema.TaggedStruct("PresenterView", { view: PresenterViewSchema }),
  Schema.TaggedStruct("ViewerView", { view: ViewerViewSchema }),
  // The command is applied (or was already: a retry is accepted again). The
  // new view follows on every socket of both roles.
  Schema.TaggedStruct("Accepted", {
    commandId: Schema.String,
    revision: Schema.Int,
  }),
  Schema.TaggedStruct("Rejected", {
    commandId: Schema.String,
    reason: AssessmentRejectionReasonSchema,
  }),
  Schema.TaggedStruct("Signal", { payload: Schema.String }),
  // Never log `url`: it carries the signature.
  Schema.TaggedStruct("Stimulus", {
    assetId: Schema.String,
    expiresAt: Schema.Int,
    url: Schema.String,
  }),
  // Presenter only, after the session ended (and again on `Hello`).
  Schema.TaggedStruct("Finalization", { state: SessionFinalizationSchema }),
  // A frame that isn't a valid client message. The socket stays open.
  Schema.TaggedStruct("BadMessage", {}),
]);

export type SessionServerMessage = typeof SessionServerMessageSchema.Type;

export const SessionClientMessageJson = Schema.fromJsonString(
  SessionClientMessageSchema
);

export const SessionServerMessageJson = Schema.fromJsonString(
  SessionServerMessageSchema
);

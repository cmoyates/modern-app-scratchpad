// Spike (#20, never merged): the wire protocol of a Schema-backed,
// hibernation-aware session socket, and its credential.
import {
  AssessmentCommandSchema,
  PresenterViewSchema,
  ViewerViewSchema,
} from "@repo/domain/assessment-session";
import type { AssessmentDefinition } from "@repo/domain/assessment-session";
import { Result, Schema } from "effect";
import { Base64Url } from "effect/encoding";

export const RoleSchema = Schema.Literals(["presenter", "viewer"]);

export type Role = typeof RoleSchema.Type;

// Client → server.
const ClientMessageSchema = Schema.Union([
  // First-message auth (the alternative to the subprotocol credential).
  Schema.TaggedStruct("Auth", { token: Schema.String }),
  // Ask for the current view (on connect and after any reconnect).
  Schema.TaggedStruct("Hello", {}),
  Schema.TaggedStruct("Command", { command: AssessmentCommandSchema }),
  // WebRTC signaling: relayed to the other participant, never stored.
  Schema.TaggedStruct("Signal", { payload: Schema.String }),
]);


const serverFields = {
  // Which in-memory instance answered: a new value on the same socket means
  // the object was evicted (hibernated) and reconstructed in between.
  instance: Schema.String,
};

// Server → client.
const ServerMessageSchema = Schema.Union([
  Schema.TaggedStruct("View", {
    ...serverFields,
    seq: Schema.Int,
    view: Schema.Union([PresenterViewSchema, ViewerViewSchema]),
  }),
  Schema.TaggedStruct("Ack", {
    ...serverFields,
    commandId: Schema.String,
    rowsWritten: Schema.Int,
  }),
  Schema.TaggedStruct("Rejected", {
    ...serverFields,
    commandId: Schema.String,
    reason: Schema.String,
  }),
  Schema.TaggedStruct("Signal", {
    ...serverFields,
    from: RoleSchema,
    payload: Schema.String,
  }),
  Schema.TaggedStruct("Error", { ...serverFields, reason: Schema.String }),
]);

export type ServerMessage = typeof ServerMessageSchema.Type;

export const decodeClientMessage = Schema.decodeUnknownEffect(
  Schema.fromJsonString(ClientMessageSchema)
);

export const encodeServerMessage = Schema.encodeEffect(
  Schema.fromJsonString(ServerMessageSchema)
);

// --- Credential ----------------------------------------------------------------

// `<payload>.<signature>`, both base64url. Session-scoped (room), role-bound,
// expiring, and tied to a generation that revocation bumps.
const ClaimsSchema = Schema.Struct({
  exp: Schema.Int,
  gen: Schema.Int,
  role: RoleSchema,
  room: Schema.String,
});

export type Claims = typeof ClaimsSchema.Type;

const fromBase64Url = (text: string) =>
  Result.getOrElse(Base64Url.decode(text), () => new Uint8Array());

const hmacKey = (secret: string) =>
  crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { hash: "SHA-256", name: "HMAC" },
    false,
    ["sign", "verify"]
  );

export const signCredential = async (secret: string, claims: Claims) => {
  const payload = Base64Url.encode(
    new TextEncoder().encode(JSON.stringify(claims))
  );

  const signature = await crypto.subtle.sign(
    "HMAC",
    await hmacKey(secret),
    new TextEncoder().encode(payload)
  );

  return `${payload}.${Base64Url.encode(new Uint8Array(signature))}`;
};

const decodeClaims = Schema.decodeUnknownSync(
  Schema.fromJsonString(ClaimsSchema)
);

// Signature only; expiry, room and generation are the caller's checks.
export const verifyCredential = async (secret: string, token: string) => {
  const [payload, signature] = token.split(".");

  if (payload === undefined || signature === undefined) {
    return null;
  }

  try {
    const valid = await crypto.subtle.verify(
      "HMAC",
      await hmacKey(secret),
      fromBase64Url(signature),
      new TextEncoder().encode(payload)
    );

    return valid
      ? decodeClaims(new TextDecoder().decode(fromBase64Url(payload)))
      : null;
  } catch {
    return null;
  }
};

// The subprotocol the server accepts; the credential rides as a second
// offered protocol (`Sec-WebSocket-Protocol: session.v1, <token>`), so it
// stays out of the URL and the query string.
export const sessionProtocol = "session.v1";

// --- A tiny definition for the spike ---------------------------------------------

const square = (x: number, y: number) => ({ height: 0.4, width: 0.4, x, y });

export const spikeDefinition: AssessmentDefinition = {
  id: "spike",
  options: { viewerFeedback: "selection" },
  questions: [
    {
      _tag: "ImageHotspot",
      correctRegionId: "q1-a",
      id: "q1",
      regions: [
        { id: "q1-a", rect: square(0.05, 0.05) },
        { id: "q1-b", rect: square(0.55, 0.55) },
      ],
      stimulus: { assetId: "spike-1" },
    },
    {
      _tag: "ImageHotspot",
      correctRegionId: "q2-b",
      id: "q2",
      regions: [
        { id: "q2-a", rect: square(0.05, 0.05) },
        { id: "q2-b", rect: square(0.55, 0.55) },
      ],
      stimulus: { assetId: "spike-2" },
    },
  ],
  version: 1,
};

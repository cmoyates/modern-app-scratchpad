// The live session's wire formats, for any value their schemas allow: what
// one side encodes, the other side decodes, and encoding it again gives the
// same text. Catches a schema that writes JSON its own decoder refuses.
// (Compared as text: JSON writes -0 as 0, which is harmless; see
// `assessment-session.property.test.ts`.)
// Edge values are drawn rarely: a planted `Schema.Number` expiry (NaN and
// ±Infinity write as `null`) is caught in about 9 runs of 10, at 100 or 500
// inputs alike, so a miss is possible on any one run.
import { describe, expect, it } from "@effect/vitest";
import {
  InviteViewerResponseSchema,
  RedeemInvitationRequestSchema,
  RedeemInvitationResponseSchema,
  RedeemRefusedResponseSchema,
  StartSessionRequestSchema,
  StartSessionResponseSchema,
} from "@repo/contracts/session-control";
import {
  SessionClientMessageJson,
  SessionServerMessageJson,
} from "@repo/contracts/session-socket";
import { AssessmentEventSchema } from "@repo/domain/assessment-session";
import { Schema } from "effect";

const formats = {
  "assessment event (stored)": Schema.fromJsonString(AssessmentEventSchema),
  "client → session message": SessionClientMessageJson,
  "invite response": Schema.fromJsonString(InviteViewerResponseSchema),
  "redeem refused": Schema.fromJsonString(RedeemRefusedResponseSchema),
  "redeem request": Schema.fromJsonString(RedeemInvitationRequestSchema),
  "redeem response": Schema.fromJsonString(RedeemInvitationResponseSchema),
  "session → client message": SessionServerMessageJson,
  "start request": Schema.fromJsonString(StartSessionRequestSchema),
  "start response": Schema.fromJsonString(StartSessionResponseSchema),
};

describe("wire formats survive a round trip", () => {
  for (const [name, format] of Object.entries(formats)) {
    const encode = Schema.encodeSync(format);
    const decode = Schema.decodeSync(format);

    it.prop(name, [Schema.toType(format)], ([value]) => {
      const text = encode(value);

      expect(encode(decode(text))).toBe(text);
    });
  }
});

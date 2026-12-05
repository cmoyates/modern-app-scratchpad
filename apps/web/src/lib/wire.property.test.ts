// The live session's wire formats, for any value their schemas allow: what
// one side encodes, the other side decodes, and encoding it again gives the
// same text. Catches a schema that writes JSON its own decoder refuses.
// (Compared as text: JSON writes -0 as 0, which is harmless; see
// `assessment-session.property.test.ts`.)
//
// Non-finite numbers are drawn for about 1 input in 200 (measured over 40
// seeds), so each message type gets about 1,000 inputs: a `Schema.Number`
// field (NaN and ±Infinity write as `null`, which its decoder refuses) is
// then drawn on nearly every run. A union's members are drawn about evenly
// (measured: each of 8 server messages 117–132 times in 1,000), so a union
// runs 1,000 inputs per member; at 1,000 in all, a planted bug in `Accepted`
// was caught only 13 times in 20.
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

const inputsPerType = 1000;

// Each format with how many message types it holds.
const formats = [
  ["stored event", Schema.fromJsonString(AssessmentEventSchema), 3],
  ["client → session message", SessionClientMessageJson, 4],
  ["session → client message", SessionServerMessageJson, 8],
  ["invite response", Schema.fromJsonString(InviteViewerResponseSchema), 1],
  ["redeem refused", Schema.fromJsonString(RedeemRefusedResponseSchema), 1],
  ["redeem request", Schema.fromJsonString(RedeemInvitationRequestSchema), 1],
  ["redeem response", Schema.fromJsonString(RedeemInvitationResponseSchema), 1],
  ["start request", Schema.fromJsonString(StartSessionRequestSchema), 1],
  ["start response", Schema.fromJsonString(StartSessionResponseSchema), 1],
] as const;

describe("wire formats survive a round trip", () => {
  for (const [name, format, types] of formats) {
    const encode = Schema.encodeSync(format);
    const decode = Schema.decodeSync(format);

    it.prop(
      name,
      [Schema.toType(format)],
      ([value]) => {
        const text = encode(value);

        expect(encode(decode(text))).toBe(text);
      },
      { arbitrary: { runs: inputsPerType * types } }
    );
  }
});

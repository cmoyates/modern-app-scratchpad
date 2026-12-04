// The viewer's seat on the join page (#39): the invitation exchange, the
// credential it binds to this browser (kept in localStorage, so a reload or a
// reopened tab reconnects without the link), and the session client over it.
// Route-local: only the join route's component imports this, so Atom and the
// socket code stay out of the shared entry. Browser-only: nothing touches
// `window` or storage at module scope.
import {
  RedeemInvitationResponseSchema,
  RedeemRefusedResponseSchema,
} from "@repo/contracts/session-control";
import type { RedeemRefusal } from "@repo/contracts/session-control";
import { Effect, Layer, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import {
  FetchHttpClient,
  HttpClient,
  HttpClientRequest,
  HttpClientResponse,
} from "effect/http";
import { KeyValueStore } from "effect/persistence";
import { Atom } from "effect/reactivity";

import {
  sessionClientAtom,
  sessionCommandAtom,
  sessionStateAtom,
} from "./session-atoms";
import { SessionTransport } from "./session-client";

const joinPath = "/api/join";

const runtime = Atom.runtime(
  Layer.mergeAll(
    KeyValueStore.layerStorage(() => localStorage),
    FetchHttpClient.layer,
    SessionTransport.layer,
    SecureRandom.layerWebCrypto
  )
);

// This browser's seat: what `/api/join` returned, or null before joining.
export const guestSeatAtom = Atom.kvs({
  defaultValue: () => null,
  key: "guest-seat",
  runtime,
  schema: Schema.NullOr(RedeemInvitationResponseSchema),
});

// Each outcome names the invitation it was for, so a newer link in the same
// tab shows Join again.
type JoinOutcome =
  | { readonly _tag: "Joined"; readonly invitation: string }
  | {
      readonly _tag: "Refused";
      readonly invitation: string;
      readonly refusal: RedeemRefusal;
    };

const decodeJoined = HttpClientResponse.schemaJson(
  Schema.Struct({ body: RedeemInvitationResponseSchema })
);

const decodeRefused = HttpClientResponse.schemaJson(
  Schema.Struct({ body: RedeemRefusedResponseSchema })
);

// The Join button: exchanges the invitation once and stores the seat. A
// failure (network, server) is the atom's failure: the page offers a retry.
export const joinAtom = runtime.fn(
  Effect.fnUntraced(function* join(invitation: string, get: Atom.FnContext) {
    const client = yield* HttpClient.HttpClient;

    const response = yield* client.execute(
      HttpClientRequest.post(joinPath).pipe(
        HttpClientRequest.bodyJsonUnsafe({ invitation })
      )
    );

    if (response.status === 403) {
      const { body } = yield* decodeRefused(response);

      return {
        _tag: "Refused",
        invitation,
        refusal: body.refusal,
      } satisfies JoinOutcome;
    }

    const { body } = yield* decodeJoined(
      yield* HttpClientResponse.filterStatusOk(response)
    );

    get.set(guestSeatAtom, body);

    return { _tag: "Joined", invitation } satisfies JoinOutcome;
  })
);

// The viewer's session client over the stored seat; nothing before joining.
const viewerClientAtom = sessionClientAtom(runtime, (get) => {
  const seat = get(guestSeatAtom);

  return Effect.succeed(
    seat === null ? null : { ...seat, role: "viewer" as const }
  );
});

export const viewerStateAtom = sessionStateAtom(runtime, viewerClientAtom);

export const viewerCommandAtom = sessionCommandAtom(runtime, viewerClientAtom);

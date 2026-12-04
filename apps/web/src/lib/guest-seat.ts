// The viewer's seat on the join page (#39): the invitation exchange, the
// credential it binds to this browser (kept in localStorage, so a reload or a
// reopened tab reconnects without the link), and the connection's state.
// Route-local: only the join route's component imports this, so Atom and the
// socket code stay out of the shared entry. Browser-only: nothing touches
// `window` or storage at module scope.
//
// A minimal connection: it shows the seat works. The assessment screen and
// its full session client are #30.
import {
  RedeemInvitationResponseSchema,
  RedeemRefusedResponseSchema,
} from "@repo/contracts/session-control";
import type { RedeemRefusal } from "@repo/contracts/session-control";
import {
  SessionClientMessageJson,
  SessionServerMessageJson,
  sessionCloseCodes,
  sessionSubprotocol,
} from "@repo/contracts/session-socket";
import { taggedErrorClass } from "@repo/domain/errors/tagged-error-class";
import { Effect, Layer, Option, Queue, Schedule, Schema, Stream } from "effect";
import type { Cause } from "effect";
import {
  FetchHttpClient,
  HttpClient,
  HttpClientRequest,
  HttpClientResponse,
} from "effect/http";
import { KeyValueStore } from "effect/persistence";
import { Atom } from "effect/reactivity";
import * as Socket from "effect/socket/Socket";

const joinPath = "/api/join";

// A dropped connection is retried this often, this many times (about a
// minute), then left for a reload.
const reconnectEvery = "3 seconds";
const reconnectAttempts = 20;

const runtime = Atom.runtime(
  Layer.mergeAll(
    KeyValueStore.layerStorage(() => localStorage),
    FetchHttpClient.layer,
    Socket.layerWebSocketConstructorGlobal
  )
);

type GuestSeat = typeof RedeemInvitationResponseSchema.Type;

// This browser's seat: what `/api/join` returned, or null before joining.
export const guestSeatAtom = Atom.kvs({
  defaultValue: () => null,
  key: "guest-seat",
  runtime,
  schema: Schema.NullOr(RedeemInvitationResponseSchema),
});

type JoinOutcome =
  | { readonly _tag: "Joined" }
  | { readonly _tag: "Refused"; readonly refusal: RedeemRefusal };

const decodeJoined = HttpClientResponse.schemaJson(
  Schema.Struct({ body: RedeemInvitationResponseSchema })
);

const decodeRefused = HttpClientResponse.schemaJson(
  Schema.Struct({ body: RedeemRefusedResponseSchema })
);

// The Join button: exchanges the invitation once and stores the seat. A
// failure (network, server) is the atom's failure: the page offers a retry.
export const joinAtom = runtime.fn(
  Effect.fnUntraced(function* join(invitation: string, get) {
    const client = yield* HttpClient.HttpClient;

    const response = yield* client.execute(
      HttpClientRequest.post(joinPath).pipe(
        HttpClientRequest.bodyJsonUnsafe({ invitation })
      )
    );

    if (response.status === 403) {
      const { body } = yield* decodeRefused(response);

      return { _tag: "Refused", refusal: body.refusal } satisfies JoinOutcome;
    }

    const { body } = yield* decodeJoined(
      yield* HttpClientResponse.filterStatusOk(response)
    );

    get.set(guestSeatAtom, body);

    return { _tag: "Joined" } satisfies JoinOutcome;
  })
);

export type GuestConnection =
  | { readonly _tag: "Connecting" }
  | {
      readonly _tag: "Connected";
      readonly questionCount: number;
      readonly questionIndex: number;
    }
  | { readonly _tag: "Reconnecting" }
  // For good: the link was replaced, the session ended, the credential
  // expired, or reconnecting gave up.
  | {
      readonly _tag: "Closed";
      readonly reason: "replaced" | "ended" | "expired" | "lost";
    };

// The socket closed without a terminal code: worth retrying.
class ConnectionLost extends taggedErrorClass<ConnectionLost>()(
  "ConnectionLost",
  {}
) {}

const closedReasons = new Map<
  number,
  Extract<GuestConnection, { _tag: "Closed" }>["reason"]
>([
  [sessionCloseCodes.credentialRevoked, "replaced"],
  [sessionCloseCodes.sessionEnded, "ended"],
  [sessionCloseCodes.credentialExpired, "expired"],
]);

const closeCodeOf = (error: Socket.SocketError) =>
  error.reason._tag === "SocketCloseError"
    ? Option.some(error.reason.code)
    : Option.none();

const encodeClientMessage = Schema.encodeEffect(SessionClientMessageJson);

const decodeServerMessage = Schema.decodeUnknownOption(
  SessionServerMessageJson
);

const socketUrl = (sessionId: string) => {
  const url = new URL(`/api/session/${sessionId}`, window.location.href);

  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";

  return url.toString();
};

// One connection: says Hello, then reports each view's progress until the
// socket closes.
const connectOnce = (
  seat: GuestSeat,
  queue: Queue.Queue<GuestConnection, ConnectionLost | Cause.Done>
) =>
  Effect.gen(function* connect() {
    const socket = yield* Socket.makeWebSocket(socketUrl(seat.sessionId), {
      // The credential rides as a subprotocol, never in the URL.
      protocols: [sessionSubprotocol, seat.credential],
    });

    const writer = yield* socket.writer;
    const reader = yield* socket.reader;

    // A constant message: encoding it can't fail.
    const hello = yield* encodeClientMessage({ _tag: "Hello" }).pipe(
      Effect.orDie
    );

    yield* writer.write(hello);

    for (;;) {
      for (const frame of yield* reader.pull) {
        const message = decodeServerMessage(
          frame instanceof Uint8Array ? new TextDecoder().decode(frame) : frame
        );

        if (Option.isSome(message) && message.value._tag === "ViewerView") {
          const { questionCount, questionIndex } = message.value.view;

          yield* Queue.offer(queue, {
            _tag: "Connected",
            questionCount,
            questionIndex,
          });
        }
      }
    }
  }).pipe(
    Effect.scoped,
    Effect.catchTag("SocketError", (socketError) => {
      const reason = Option.flatMap(closeCodeOf(socketError), (code) =>
        Option.fromUndefinedOr(closedReasons.get(code))
      );

      return Option.match(reason, {
        onNone: () =>
          Queue.offer(queue, { _tag: "Reconnecting" }).pipe(
            Effect.andThen(Effect.fail(new ConnectionLost()))
          ),
        onSome: (closed) =>
          Queue.offer(queue, { _tag: "Closed", reason: closed }),
      });
    }),
    Effect.andThen(Queue.end(queue))
  );

const connection = (seat: GuestSeat) =>
  // An expired seat is refused before the session is reached, without a close
  // code: don't try.
  seat.expiresAt * 1000 <= Date.now()
    ? Stream.make({
        _tag: "Closed",
        reason: "expired",
      } satisfies GuestConnection)
    : liveConnection(seat);

const liveConnection = (seat: GuestSeat) =>
  Stream.callback<GuestConnection, ConnectionLost, Socket.WebSocketConstructor>(
    (queue) =>
      Queue.offer(queue, { _tag: "Connecting" }).pipe(
        Effect.andThen(connectOnce(seat, queue))
      )
  ).pipe(
    Stream.retry(
      Schedule.spaced(reconnectEvery).pipe(
        Schedule.upTo({ times: reconnectAttempts })
      )
    ),
    Stream.catchTag("ConnectionLost", () =>
      Stream.make({ _tag: "Closed", reason: "lost" } satisfies GuestConnection)
    )
  );

// The stored seat's connection; none before joining.
export const guestConnectionAtom = runtime.atom((get) => {
  const seat = get(guestSeatAtom);

  return seat === null ? Stream.empty : connection(seat);
});

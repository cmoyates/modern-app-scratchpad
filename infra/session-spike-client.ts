// #20 spike checks against the SessionSpike Worker. Usage:
//   bun spike-client.ts <baseUrl> [idleSeconds...]
// Prints one line per check; latencies in ms.
const base = process.argv[2] ?? "http://localhost:1339";
const idleSteps = process.argv.slice(3).map(Number);
const wsBase = base.replace(/^http/u, "ws");
const room = `room-${crypto.randomUUID().slice(0, 8)}`;

type Message = { _tag: string; [key: string]: unknown };

const token = async (role: string, options: { ttl?: number; gen?: number; room?: string } = {}) => {
  const params = new URLSearchParams({
    gen: String(options.gen ?? 0),
    ttl: String(options.ttl ?? 600),
  });
  const response = await fetch(`${base}/token/${options.room ?? room}/${role}?${params}`);

  return response.text();
};

class Client {
  readonly inbox: Message[] = [];
  readonly waiters: Array<(message: Message) => boolean> = [];
  closed: { code: number; reason: string } | null = null;
  opened = false;

  constructor(readonly socket: WebSocket, readonly name: string) {
    socket.addEventListener("message", (event) => {
      if (event.data === "pong") {
        this.inbox.push({ _tag: "Pong" });
      } else {
        this.inbox.push(JSON.parse(String(event.data)));
      }

      const message = this.inbox.at(-1)!;

      for (let index = this.waiters.length - 1; index >= 0; index -= 1) {
        if (this.waiters[index]!(message)) {
          this.waiters.splice(index, 1);
        }
      }
    });
    socket.addEventListener("close", (event) => {
      this.closed = { code: event.code, reason: event.reason };
    });
  }

  static open(url: string, name: string, protocols?: string[]) {
    return new Promise<Client>((resolve, reject) => {
      const socket = new WebSocket(url, protocols);
      const client = new Client(socket, name);

      socket.addEventListener("open", () => {
        client.opened = true;
        resolve(client);
      });
      socket.addEventListener("error", () => reject(new Error(`${name}: socket error`)));
      socket.addEventListener("close", (event) => {
        if (!client.opened) {
          reject(new Error(`${name}: closed before open (${event.code})`));
        }
      });
    });
  }

  send(message: unknown) {
    this.socket.send(typeof message === "string" ? message : JSON.stringify(message));
  }

  next(predicate: (message: Message) => boolean, timeoutMs = 15000) {
    return new Promise<Message>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${this.name}: timed out`)), timeoutMs);

      this.waiters.push((message) => {
        if (!predicate(message)) {
          return false;
        }

        clearTimeout(timer);
        resolve(message);

        return true;
      });
    });
  }

  waitClosed(timeoutMs = 15000) {
    return new Promise<{ code: number; reason: string }>((resolve, reject) => {
      const started = Date.now();
      const poll = () => {
        if (this.closed) {
          resolve(this.closed);
        } else if (Date.now() - started > timeoutMs) {
          reject(new Error(`${this.name}: not closed`));
        } else {
          setTimeout(poll, 20);
        }
      };

      poll();
    });
  }
}

const connectWithProtocol = async (role: string, credential?: string) =>
  Client.open(`${wsBase}/connect/${room}`, role, ["session.v1", credential ?? (await token(role))]);

const connectFirstMessage = async (role: string, credential?: string) => {
  const client = await Client.open(`${wsBase}/connect-first/${room}`, `${role}-first`);
  const view = client.next((message) => message._tag === "View");

  // A refused credential never gets a view; the caller checks the close.
  view.catch(() => undefined);
  client.send({ _tag: "Auth", token: credential ?? (await token(role)) });

  return { client, view };
};

const upgradeStatus = async (credential: string) => {
  try {
    const client = await connectWithProtocol("x", credential);

    client.socket.close();

    return "opened";
  } catch (error) {
    return String(error);
  }
};

const check = (name: string, ok: boolean, detail = "") =>
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);

let commandCount = 0;

const tap = (questionId: string, x = 0.1, y = 0.1) => ({
  _tag: "Command",
  command: {
    _tag: "Tap",
    commandId: `c${(commandCount += 1)}-${room}`,
    point: { x, y },
    questionId,
  },
});

// --- Run --------------------------------------------------------------------

const presenter = await connectWithProtocol("presenter");
const presenterHello = presenter.next((message) => message._tag === "View");

presenter.send({ _tag: "Hello" });

const firstView = await presenterHello;

check("subprotocol credential seats presenter", firstView._tag === "View");
check(
  "server picked session.v1",
  presenter.socket.protocol === "session.v1",
  presenter.socket.protocol
);

const { client: viewer, view: viewerFirst } = await connectFirstMessage("viewer");
const viewerView = await viewerFirst;
const viewerSeesAnswerKey = JSON.stringify(viewerView).includes("correctRegionId");

check("first-message credential seats viewer", viewerView._tag === "View");
check("viewer projection hides the answer key", !viewerSeesAnswerKey);

// Push latency: presenter tap → viewer View.
const latencies: number[] = [];
const instances = new Set<string>();

for (let index = 0; index < 10; index += 1) {
  const started = performance.now();
  const pushed = viewer.next((message) => message._tag === "View");
  const acked = presenter.next((message) => message._tag === "Ack");

  presenter.send(tap("q1", index % 2 === 0 ? 0.1 : 0.7, 0.1 + (index % 2) * 0.6));

  const [view, ack] = await Promise.all([pushed, acked]);

  latencies.push(performance.now() - started);
  instances.add(String(view.instance));

  if (index === 0) {
    check("tap persists one row", ack.rowsWritten === 1, `rowsWritten=${ack.rowsWritten}`);
  }
}

latencies.sort((a, b) => a - b);
check(
  "state push to both (warm)",
  true,
  `p50=${latencies[5]?.toFixed(1)} max=${latencies.at(-1)?.toFixed(1)} instances=${instances.size}`
);

// Signaling relay, both directions, no storage.
const signalStarted = performance.now();
const relayed = presenter.next((message) => message._tag === "Signal");

viewer.send({ _tag: "Signal", payload: JSON.stringify({ sdp: "offer" }) });

const signal = await relayed;

check(
  "signal relayed viewer → presenter",
  signal.from === "viewer",
  `${(performance.now() - signalStarted).toFixed(1)}ms`
);

// Rejection from the real state machine: a stale question.
const rejected = presenter.next((message) => message._tag === "Rejected");

presenter.send(tap("q2"));
check("stale question rejected", (await rejected).reason === "stale_question");

// Auto-response ping.
const pong = presenter.next((message) => message._tag === "Pong");

presenter.send("ping");
check("ping answered", (await pong)._tag === "Pong");

// Identity at upgrade.
const goodPresenter = await token("presenter");
const [payload] = goodPresenter.split(".");
const forged = `${payload}.${"A".repeat(43)}`;

check("forged credential refused at upgrade", (await upgradeStatus(forged)) !== "opened");
check(
  "expired credential refused at upgrade",
  (await upgradeStatus(await token("presenter", { ttl: -10 }))) !== "opened"
);
check(
  "wrong-room credential refused at upgrade",
  (await upgradeStatus(await token("presenter", { room: "other-room" }))) !== "opened"
);

// Forged on the first-message path: the socket opens, then closes.
const forgedFirst = await Client.open(`${wsBase}/connect-first/${room}`, "forged-first");

forgedFirst.send({ _tag: "Auth", token: forged });
check("forged first-message credential closed", (await forgedFirst.waitClosed()).code === 4403);

// A pending (unauthenticated) socket can't act.
const pending = await Client.open(`${wsBase}/connect-first/${room}`, "pending");

pending.send(tap("q1"));
check("unauthenticated command closed", (await pending.waitClosed()).code === 4400);

// Revocation reaches the open viewer socket; the old credential no longer
// opens; a new-generation credential does.
const oldViewerToken = await token("viewer");
const revoked = await fetch(`${base}/revoke/${room}/viewer`, { method: "POST" }).then((r) => r.json());

check("revoke closes open viewer socket", (await viewer.waitClosed()).code === 4403, JSON.stringify(revoked));

const reuse = await connectFirstMessage("viewer", oldViewerToken).then(
  async ({ client }) => (await client.waitClosed()).code,
  (error) => String(error)
);

check("old-generation credential refused", reuse === 4403, String(reuse));

const { client: viewer2, view: viewer2View } = await connectFirstMessage(
  "viewer",
  await token("viewer", { gen: 1 })
);

check("new-generation credential seats", (await viewer2View)._tag === "View");

// Recovery: drop the presenter, reconnect, snapshot has the same seq.
const seqBefore = (await (async () => {
  const view = presenter.next((message) => message._tag === "View");

  presenter.send({ _tag: "Hello" });

  return view;
})()).seq;

presenter.socket.close(1000, "drop");

const presenter2 = await connectWithProtocol("presenter");
const snapshot = presenter2.next((message) => message._tag === "View");

presenter2.send({ _tag: "Hello" });

const recovered = await snapshot;

check("reconnect snapshot keeps seq", recovered.seq === seqBefore, `seq=${recovered.seq}`);

// Hibernation probe: idle, then tap; a new instance id = reconstructed.
let lastInstance = String(recovered.instance);

for (const idle of idleSteps) {
  // Keep pinging during idle to check pings don't keep it awake.
  const pinger = setInterval(() => presenter2.send("ping"), 5000);

  await Bun.sleep(idle * 1000);
  clearInterval(pinger);

  const started = performance.now();
  const pushed = viewer2.next((message) => message._tag === "View");

  presenter2.send(tap("q1"));

  const view = await pushed;
  const woke = view.instance !== lastInstance;

  console.log(
    `INFO idle ${idle}s → ${woke ? "NEW instance (was evicted)" : "same instance"}, push ${(performance.now() - started).toFixed(1)}ms`
  );
  lastInstance = String(view.instance);
}

presenter2.socket.close(1000, "done");
viewer2.socket.close(1000, "done");

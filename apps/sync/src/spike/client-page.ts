// Spike (#20): a browser page that runs the core checks in one tab: presenter
// over the subprotocol credential, viewer over first-message auth, a tap pushed
// to both, a signal relayed, a reconnect snapshot. Results land in #log.
export const clientPage = `<!doctype html>
<html><head><meta name="viewport" content="width=device-width"><title>session spike</title></head>
<body><h1>session spike</h1><pre id="log">running…</pre><script type="module">
const log = (line) => { document.getElementById("log").textContent += "\\n" + line; };
const room = "browser-" + Math.random().toString(36).slice(2, 8);
const wsBase = location.origin.replace(/^http/, "ws");
const token = (role) => fetch("/token/" + room + "/" + role).then((r) => r.text());
const open = (url, protocols) => new Promise((resolve, reject) => {
  const socket = new WebSocket(url, protocols);
  socket.inbox = [];
  socket.onmessage = (event) => socket.inbox.push(event.data === "pong" ? { _tag: "Pong" } : JSON.parse(event.data));
  socket.onopen = () => resolve(socket);
  socket.onerror = () => reject(new Error("socket error"));
});
const next = (socket, tag, timeout = 5000) => new Promise((resolve, reject) => {
  const started = Date.now();
  const poll = () => {
    const index = socket.inbox.findIndex((m) => m._tag === tag);
    if (index >= 0) { resolve(socket.inbox.splice(index, 1)[0]); }
    else if (Date.now() - started > timeout) { reject(new Error("timed out waiting for " + tag)); }
    else { setTimeout(poll, 5); }
  };
  poll();
});
try {
  log("ua: " + navigator.userAgent);
  const presenter = await open(wsBase + "/connect/" + room, ["session.v1", await token("presenter")]);
  log("PASS presenter open, protocol=" + presenter.protocol);
  presenter.send(JSON.stringify({ _tag: "Hello" }));
  await next(presenter, "View");
  const viewer = await open(wsBase + "/connect-first/" + room);
  viewer.send(JSON.stringify({ _tag: "Auth", token: await token("viewer") }));
  await next(viewer, "View");
  log("PASS viewer seated by first message");
  presenter.inbox.length = 0; viewer.inbox.length = 0;
  const started = performance.now();
  presenter.send(JSON.stringify({ _tag: "Command", command: { _tag: "Tap", commandId: "b1-" + room, questionId: "q1", point: { x: 0.1, y: 0.1 } } }));
  const [delivered] = await Promise.all([next(viewer, "View"), next(presenter, "Ack")]);
  log("PASS tap pushed to viewer in " + (performance.now() - started).toFixed(1) + "ms");
  viewer.send(JSON.stringify({ _tag: "Signal", payload: "offer" }));
  const signal = await next(presenter, "Signal");
  log("PASS signal relayed from " + signal.from);
  presenter.send("ping");
  await next(presenter, "Pong");
  log("PASS ping answered");
  presenter.close(1000, "drop");
  const again = await open(wsBase + "/connect/" + room, ["session.v1", await token("presenter")]);
  again.send(JSON.stringify({ _tag: "Hello" }));
  const snapshot = await next(again, "View");
  log((snapshot.seq === delivered.seq ? "PASS" : "FAIL") + " reconnect snapshot seq=" + snapshot.seq + " (before drop " + delivered.seq + ")");
  log("DONE");
} catch (error) { log("FAIL " + error.message); }
</script></body></html>`;

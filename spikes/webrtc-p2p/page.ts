// Spike (#21) test page: perfect negotiation (MDN pattern) over the
// SignalRoom socket, Cloudflare STUN/TURN ICE servers from `/ice`.
// Query: `?room=<name>` (default "test"), `&relay=1` forces TURN.
// Live status is in `#status` and `window.spikeStatus` for automation.
export const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>WebRTC P2P spike</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 12px; }
  video { width: 45%; max-width: 480px; background: #111; }
  pre { white-space: pre-wrap; font-size: 12px; }
</style>
</head>
<body>
<button id="join">Join</button>
<div>
  <video id="local" autoplay playsinline muted></video>
  <video id="remote" autoplay playsinline></video>
</div>
<pre id="status">idle</pre>
<script>
const params = new URLSearchParams(location.search);
const room = params.get("room") || "test";
const forceRelay = params.get("relay") === "1";
const status = { room, forceRelay, events: [] };
window.spikeStatus = status;
const log = (event) => { status.events.push(event); render(); };
const render = () => {
  document.getElementById("status").textContent = JSON.stringify(status, null, 2);
};

const start = async () => {
  document.getElementById("join").disabled = true;
  const iceResponse = await fetch("/ice");
  const ice = await iceResponse.json();
  status.iceStatus = iceResponse.status;
  status.iceUrls = (ice.iceServers || []).flatMap((server) =>
    [].concat(server.urls)
  );

  const local = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
  document.getElementById("local").srcObject = local;
  log("media");

  const scheme = location.protocol === "https:" ? "wss" : "ws";
  const socket = new WebSocket(scheme + "://" + location.host + "/signal/" + room);
  const send = (message) => socket.send(JSON.stringify(message));

  let pc;
  let polite = false;
  let makingOffer = false;
  let ignoreOffer = false;

  const createPeer = () => {
    pc = new RTCPeerConnection({
      iceServers: ice.iceServers,
      iceTransportPolicy: forceRelay ? "relay" : "all",
    });
    for (const track of local.getTracks()) pc.addTrack(track, local);
    pc.ontrack = ({ streams }) => {
      document.getElementById("remote").srcObject = streams[0];
      log("remote-track");
    };
    pc.onicecandidate = ({ candidate }) => send({ type: "candidate", candidate });
    pc.onnegotiationneeded = async () => {
      try {
        makingOffer = true;
        await pc.setLocalDescription();
        send({ type: "description", description: pc.localDescription });
      } catch (error) {
        log("offer-error " + error);
      } finally {
        makingOffer = false;
      }
    };
    pc.onconnectionstatechange = () => {
      status.connectionState = pc.connectionState;
      log("connection " + pc.connectionState);
      if (pc.connectionState === "failed") pc.restartIce();
    };
  };

  socket.onmessage = async ({ data }) => {
    const message = JSON.parse(data);
    if (message.type === "welcome") {
      polite = message.polite;
      status.polite = polite;
      log("welcome polite=" + polite);
      if (polite) createPeer();
      return;
    }
    if (message.type === "peer-joined") {
      log("peer-joined");
      if (!pc) createPeer();
      return;
    }
    if (message.type === "peer-left") {
      // The other side reloads or rejoins with a fresh peer connection, so
      // this side starts over too; the rejoiner is the polite one.
      log("peer-left");
      if (pc) pc.close();
      pc = undefined;
      makingOffer = false;
      ignoreOffer = false;
      polite = false;
      status.connectionState = "closed";
      document.getElementById("remote").srcObject = null;
      return;
    }
    try {
      if (message.type === "description") {
        if (!pc) createPeer();
        const { description } = message;
        const collision = description.type === "offer" &&
          (makingOffer || pc.signalingState !== "stable");
        ignoreOffer = !polite && collision;
        if (ignoreOffer) { log("ignored-offer"); return; }
        await pc.setRemoteDescription(description);
        if (description.type === "offer") {
          await pc.setLocalDescription();
          send({ type: "description", description: pc.localDescription });
        }
      } else if (message.type === "candidate" && pc) {
        try {
          await pc.addIceCandidate(message.candidate);
        } catch (error) {
          if (!ignoreOffer) throw error;
        }
      }
    } catch (error) {
      log("signal-error " + error);
    }
  };
  socket.onclose = (event) => log("socket-close " + event.code);

  setInterval(async () => {
    if (!pc) return;
    const stats = await pc.getStats();
    const reports = [...stats.values()];
    const pair = reports.find((report) =>
      report.type === "candidate-pair" && report.nominated && report.state === "succeeded");
    if (pair) {
      const localCandidate = stats.get(pair.localCandidateId);
      const remoteCandidate = stats.get(pair.remoteCandidateId);
      status.localCandidateType = localCandidate && localCandidate.candidateType;
      status.remoteCandidateType = remoteCandidate && remoteCandidate.candidateType;
      status.relayProtocol = localCandidate && localCandidate.relayProtocol;
      status.roundTripMs = pair.currentRoundTripTime && Math.round(pair.currentRoundTripTime * 1000);
    }
    const inboundVideo = reports.find((report) => report.type === "inbound-rtp" && report.kind === "video");
    const inboundAudio = reports.find((report) => report.type === "inbound-rtp" && report.kind === "audio");
    status.framesDecoded = inboundVideo && inboundVideo.framesDecoded;
    status.videoBytesReceived = inboundVideo && inboundVideo.bytesReceived;
    status.audioBytesReceived = inboundAudio && inboundAudio.bytesReceived;
    render();
  }, 1000);
};

document.getElementById("join").addEventListener("click", () => {
  start().catch((error) => log("start-error " + error));
});
render();
</script>
</body>
</html>`;

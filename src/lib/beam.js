import { getIceConfig, createSignaling } from "./signaling";
import { createSpool } from "./spool";

/* ============================================================================
   The Beam engine — real WebRTC data-channel file transfer. Your device IS the
   server. Bytes go peer-to-peer (DTLS-encrypted). Works between two browser
   tabs out of the box (BroadcastChannel signaling) and across devices through
   the signaling Worker.

   Connections drop all the time on phones (screen lock, Wi-Fi to cellular), so
   a transfer never depends on one connection. The receiver owns reconnecting:
   it opens a fresh session and asks for every unfinished file from the byte it
   already has on disk.
   ========================================================================== */

// Chrome closes the channel once 16 MB are buffered and refuses messages above
// 256 KB, so both limits stay below that.
const CHUNK = 256 * 1024;
const READ_BLOCK = 4 * 1024 * 1024; // read from disk in larger blocks than we send
const HIGH_WATER = 6 * 1024 * 1024;
const OVERDRIVE_HIGH_WATER = 10 * 1024 * 1024;
const LOW_WATER = 1 * 1024 * 1024;
const LAN_LOW_WATER = 4 * 1024 * 1024;
const LAN_RTT_MS = 8; // selected-pair RTT below this ⇒ treat as same-network

// SCTP accepting bytes does not mean the receiver has written them to disk.
// Keep a second, application-level window so a fast sender cannot overwhelm a
// slower disk and pile up gigabytes of pending writes in memory.
const RECEIVER_WINDOW = 16 * 1024 * 1024;
const LAN_RECEIVER_WINDOW = 32 * 1024 * 1024;
const WRITE_BLOCK = 1024 * 1024; // receiver folds small messages into 1 MB writes

const DISCONNECT_GRACE = 5000;
const HANDSHAKE_TIMEOUT = 15_000;
const UNREACHABLE_AFTER = 12_000;
const SILENCE_LIMIT = 10_000;

function bars(rtt) {
  if (rtt < 40) return 5;
  if (rtt < 90) return 4;
  if (rtt < 160) return 3;
  if (rtt < 300) return 2;
  return 1;
}

function parse(data) {
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
}

function sendCtrl(channel, msg) {
  if (channel?.readyState !== "open") return false;
  try {
    channel.send(JSON.stringify(msg));
    return true;
  } catch {
    return false;
  }
}

function closePeer(pc, channel) {
  try { channel?.close(); } catch { /* already closed */ }
  try { pc?.close(); } catch { /* already closed */ }
}

// ICE candidates can arrive before the remote description. Adding them early
// throws and loses them, which shows up as "stuck on connecting", so they wait.
async function addCandidate(link, candidate) {
  if (!link.pc?.remoteDescription) {
    link.pendingCandidates.push(candidate);
    return;
  }
  await link.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
}

async function drainCandidates(link) {
  for (const candidate of link.pendingCandidates.splice(0)) {
    await link.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
  }
}

export class BeamHost {
  constructor(beamId, selfId, files, manifest, cb = {}) {
    this.beamId = beamId;
    this.selfId = selfId;
    this.files = files;
    this.manifest = manifest;
    this.cb = cb;
    this.peers = new Map();
    this.kicked = new Set();
    this.highWater = HIGH_WATER;
    this.closed = false;
    this.timer = null;

    this.sig = createSignaling(beamId, selfId);
    this.sig.onMessage((m) => void this.onSignal(m).catch(() => {}));
    // Invite anyone already waiting, now and whenever signaling comes back.
    this.sig.onOpen(() => this.hello());
    this.hello();
    this.wake = () => {
      if (document.visibilityState !== "visible") return;
      this.sig.reconnect();
      this.hello();
    };
    document.addEventListener("visibilitychange", this.wake);
    window.addEventListener("online", this.wake);
    this.startSpeedLoop();
  }

  hello() {
    if (!this.closed) this.sig.send({ kind: "hello", beam: this.beamId, from: this.selfId });
  }

  // Overdrive widens the pipe so the ordered channel pipelines harder. Honest:
  // it cannot beat the network or the other device.
  setOverdrive(on) {
    this.highWater = on ? OVERDRIVE_HIGH_WATER : HIGH_WATER;
  }

  // Live add/remove of streamed files — rebroadcasts the manifest to everyone.
  addFiles(hostFiles) {
    for (const hostFile of hostFiles) {
      if (!this.files.some((f) => f.meta.id === hostFile.meta.id)) this.files.push(hostFile);
    }
    this.refreshManifest();
  }

  removeFiles(ids) {
    this.files = this.files.filter((f) => !ids.includes(f.meta.id));
    this.refreshManifest();
  }

  refreshManifest() {
    this.manifest = {
      ...this.manifest,
      files: this.files.map((f) => ({ id: f.meta.id, name: f.meta.name, size: f.meta.size, mime: f.meta.mime })),
      totalSize: this.files.reduce((a, f) => a + f.meta.size, 0),
    };
    this.peers.forEach((p) => sendCtrl(p.channel, { t: "manifest", manifest: this.manifest }));
  }

  kick(recipientId) {
    const p = this.peers.get(recipientId);
    if (!p) return;
    this.kicked.add(recipientId);
    sendCtrl(p.channel, { t: "kicked" });
    this.peers.delete(recipientId);
    this.releaseWaiters(p);
    setTimeout(() => closePeer(p.pc, p.channel), 150); // let the notice leave first
    this.cb.onRecipientLeave?.(recipientId);
  }

  update(p, patch) {
    Object.assign(p.recipient, patch);
    if (this.peers.get(p.recipient.id) === p) this.cb.onRecipientUpdate?.(p.recipient.id, patch);
  }

  async onSignal(m) {
    if (this.closed || m.beam !== this.beamId) return;
    const p = this.peers.get(m.from);
    if (m.kind === "join") {
      if (this.kicked.has(m.from)) return;
      const sameSession = p && p.session === (m.session || "");
      if (sameSession && p.channel?.readyState === "open") return;
      if (sameSession && !["failed", "closed"].includes(p.pc?.connectionState)) {
        // The offer or its answer got lost on the way: say it again.
        if (p.offer && !p.pc.remoteDescription) this.sendOffer(p);
        return;
      }
      await this.createPeer(m.from, m.session || "");
      return;
    }
    if (!p || (m.session && m.session !== p.session)) return;
    if (m.kind === "answer" && m.to === this.selfId) {
      if (p.pc?.signalingState !== "have-local-offer") return;
      await p.pc.setRemoteDescription(new RTCSessionDescription(m.sdp));
      await drainCandidates(p);
    } else if (m.kind === "ice" && m.to === this.selfId) {
      if (m.candidate) await addCandidate(p, m.candidate);
    } else if (m.kind === "bye" && m.__id) {
      // Only a goodbye from the device itself counts. The relay also announces
      // one when a signaling socket drops, while files may still be flowing.
      this.peers.delete(m.from);
      this.releaseWaiters(p);
      closePeer(p.pc, p.channel);
      this.cb.onRecipientLeave?.(m.from);
    }
  }

  sendOffer(p) {
    this.sig.send({ kind: "offer", beam: this.beamId, from: this.selfId, to: p.recipient.id, session: p.session, sdp: p.offer });
  }

  async createPeer(remoteId, session) {
    const previous = this.peers.get(remoteId);
    const p = {
      session,
      pc: null,
      channel: null,
      offer: null,
      pendingCandidates: [],
      recipient: previous?.recipient || { id: remoteId, signal: 4, progress: 0, speed: 0, status: "reading", startedAt: Date.now() },
      requests: [],
      streaming: false,
      version: 1,
      sent: 0,
      ackedTotal: 0,
      acked: new Map(),
      sentOf: new Map(),
      stored: new Set(),
      failed: new Set(),
      waiters: new Set(),
    };
    // Registered before the first await, so a repeated join cannot build two.
    this.peers.set(remoteId, p);
    if (previous) {
      this.releaseWaiters(previous);
      closePeer(previous.pc, previous.channel);
    } else {
      this.cb.onRecipientJoin?.(p.recipient);
    }

    const config = await getIceConfig();
    if (this.closed || this.peers.get(remoteId) !== p) return;
    const pc = new RTCPeerConnection(config);
    const channel = pc.createDataChannel("beam", { ordered: true });
    channel.binaryType = "arraybuffer";
    channel.bufferedAmountLowThreshold = LOW_WATER;
    p.pc = pc;
    p.channel = channel;

    pc.onicecandidate = (e) => {
      if (!e.candidate || this.closed) return;
      this.sig.send({ kind: "ice", beam: this.beamId, from: this.selfId, to: remoteId, session, candidate: e.candidate.toJSON() });
    };
    const lost = () => {
      this.releaseWaiters(p);
      this.update(p, { status: "disconnected", speed: 0 });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState !== "failed") return;
      lost();
      closePeer(pc, channel); // tells the other side to come back right away
    };
    channel.onclose = lost;
    channel.onopen = () => {
      if (p.recipient.status === "disconnected") this.update(p, { status: "reading" });
      sendCtrl(channel, { t: "manifest", manifest: this.manifest });
    };
    channel.onmessage = (e) => this.onChannelMsg(p, e.data);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    p.offer = offer;
    this.sendOffer(p);
  }

  onChannelMsg(p, data) {
    const msg = typeof data === "string" ? parse(data) : null;
    if (!msg || this.peers.get(p.recipient.id) !== p) return;
    if (msg.t === "ready") {
      p.version = Number(msg.v) || 1;
    } else if (msg.t === "extract") {
      p.requests.push({ fileIds: msg.fileIds || [], offsets: msg.offsets || {} });
      void this.serve(p);
    } else if (msg.t === "progress") {
      const total = msg.total || this.manifest.totalSize || 1;
      const now = Date.now();
      const dt = (now - (p.lastTime || now)) / 1000;
      const speed = dt > 0 && msg.received >= (p.lastBytes || 0) ? (msg.received - (p.lastBytes || 0)) / dt : 0;
      p.lastBytes = msg.received;
      p.lastTime = now;
      p.lastProgressAt = now;
      this.update(p, { progress: Math.min(1, msg.received / total), speed: p.recipient.speed * 0.6 + speed * 0.4 });
    } else if (msg.t === "complete") {
      this.update(p, { status: "complete", progress: 1, speed: 0, completedAt: Date.now() });
    } else if (msg.t === "meta") {
      if (msg.region) this.update(p, { region: msg.region });
    } else if (msg.t === "chunk-ack") {
      const before = p.acked.get(msg.id) || 0;
      const after = Math.max(before, Number(msg.offset) || 0);
      p.acked.set(msg.id, after);
      p.ackedTotal += after - before;
      this.checkWaiters(p);
    } else if (msg.t === "file-stored") {
      p.stored.add(msg.id);
      this.checkWaiters(p);
    } else if (msg.t === "file-error") {
      // The other side gave up on this file: stop sending it, and stop counting
      // its unconfirmed bytes so the files behind it are not held up.
      const sent = p.sentOf.get(msg.id) || 0;
      p.ackedTotal += Math.max(0, sent - (p.acked.get(msg.id) || 0));
      p.acked.set(msg.id, sent);
      p.failed.add(msg.id);
      p.stored.add(msg.id);
      this.checkWaiters(p);
    }
  }

  /* Waiting ends when its condition holds, or fails as soon as the connection
     is gone. There is deliberately no timer: a slow disk or a locked phone is
     not an error, and a dead link is reported by the channel itself. */
  waitFor(p, condition) {
    if (condition()) return Promise.resolve();
    if (p.gone) return Promise.reject(new Error("Connection lost"));
    return new Promise((resolve, reject) => p.waiters.add({ condition, resolve, reject }));
  }

  checkWaiters(p) {
    for (const waiter of p.waiters) {
      if (!waiter.condition()) continue;
      p.waiters.delete(waiter);
      waiter.resolve();
    }
  }

  releaseWaiters(p) {
    p.gone = true;
    p.requests = [];
    for (const waiter of p.waiters) waiter.reject(new Error("Connection lost"));
    p.waiters.clear();
  }

  // One request at a time per person: the channel is a single ordered pipe.
  async serve(p) {
    if (p.streaming) return;
    p.streaming = true;
    this.update(p, { status: "extracting", startedAt: Date.now() });
    try {
      while (p.requests.length) await this.streamFiles(p, p.requests.shift());
    } catch {
      /* the connection went away; the receiver resumes with a new one */
    } finally {
      p.streaming = false;
    }
  }

  async streamFiles(p, { fileIds, offsets }) {
    const sentIds = [];
    for (const id of fileIds) {
      const entry = this.files.find((f) => f.meta.id === id);
      if (!entry) {
        sendCtrl(p.channel, { t: "file-missing", id });
        continue;
      }
      const { meta, file } = entry;
      const start = Math.min(file.size, Math.max(0, Math.floor(Number(offsets[id]) || 0)));
      p.acked.set(id, start);
      p.sentOf.set(id, start);
      p.stored.delete(id);
      p.failed.delete(id);
      sendCtrl(p.channel, { t: "file-begin", id, name: meta.name, size: meta.size, mime: meta.mime, offset: start });
      try {
        await this.streamFile(p, id, file, start);
      } catch (error) {
        if (error?.code !== "UNREADABLE") throw error;
        sendCtrl(p.channel, { t: "file-missing", id });
        continue;
      }
      sendCtrl(p.channel, { t: "file-end", id });
      sentIds.push(id);
      // Tabs opened before this version handle one file at a time.
      if (p.version < 2) await this.waitFor(p, () => p.stored.has(id));
    }
    await this.waitFor(p, () => sentIds.every((id) => p.stored.has(id)));
    sendCtrl(p.channel, { t: "transfer-end", fileIds: sentIds });
  }

  async streamFile(p, id, file, start) {
    const { channel } = p;
    const limit = p.pc.sctp?.maxMessageSize;
    const chunk = Math.min(CHUNK, limit > 0 ? limit : CHUNK);
    const read = (offset) => file.slice(offset, offset + READ_BLOCK).arrayBuffer().catch(() => {
      throw Object.assign(new Error("The file can no longer be read"), { code: "UNREADABLE" });
    });
    const drained = () => channel.bufferedAmount <= channel.bufferedAmountLowThreshold;
    channel.onbufferedamountlow = () => this.checkWaiters(p);

    let upcoming = start < file.size ? read(start) : null;
    for (let offset = start; offset < file.size;) {
      const block = await upcoming;
      const next = offset + block.byteLength;
      // Overlap the next disk read with sending this block.
      upcoming = next < file.size ? read(next) : null;
      upcoming?.catch(() => {});
      for (let at = 0; at < block.byteLength; at += chunk) {
        const allowance = p.turbo ? LAN_RECEIVER_WINDOW : RECEIVER_WINDOW;
        if (p.sent - p.ackedTotal >= allowance) await this.waitFor(p, () => p.sent - p.ackedTotal < allowance);
        if (channel.bufferedAmount > this.highWater) await this.waitFor(p, drained);
        if (p.failed.has(id)) return;
        const part = block.slice(at, at + chunk);
        for (let attempt = 1; ; attempt += 1) {
          if (p.gone || channel.readyState !== "open") throw new Error("Connection lost");
          try {
            channel.send(part);
            break;
          } catch (error) {
            if (attempt > 250) throw error;
            // Buffer momentarily full: wait for it to drain and send again.
            await new Promise((resolve) => setTimeout(resolve, 40));
          }
        }
        p.sent += part.byteLength;
        p.sentOf.set(id, offset + at + part.byteLength);
      }
      offset = next;
    }
  }

  // A direct same-network link (host↔host, no relay, tiny RTT) can take a wider
  // window. Detected from getStats — never surfaced in the UI.
  maybeTurbo(p, pair, candidates) {
    const ends = [candidates.get(pair.localCandidateId), candidates.get(pair.remoteCandidateId)];
    if (ends.some((c) => !c || c.candidateType === "relay")) return;
    const local = ends.every((c) => c.candidateType === "host" || c.candidateType === "prflx");
    const quick = pair.currentRoundTripTime != null && pair.currentRoundTripTime * 1000 < LAN_RTT_MS;
    if (!local && !quick) return;
    p.turbo = true;
    p.channel.bufferedAmountLowThreshold = LAN_LOW_WATER;
    this.checkWaiters(p);
  }

  async readStats(p) {
    const stats = await p.pc?.getStats?.();
    if (!stats) return;
    const candidates = new Map();
    let pair = null;
    stats.forEach((report) => {
      if (report.type === "local-candidate" || report.type === "remote-candidate") candidates.set(report.id, report);
      if (report.type === "candidate-pair" && report.state === "succeeded" && (report.nominated || report.selected)) pair = report;
    });
    if (!pair) return;
    if (pair.currentRoundTripTime != null) {
      const signal = bars(pair.currentRoundTripTime * 1000);
      if (signal !== p.recipient.signal) this.update(p, { signal });
    }
    if (!p.turbo) this.maybeTurbo(p, pair, candidates);
  }

  startSpeedLoop() {
    this.timer = setInterval(() => {
      let total = 0;
      this.peers.forEach((p) => {
        const stale = Date.now() - (p.lastProgressAt || 0) > 1500;
        if (stale && p.recipient.speed) this.update(p, { speed: 0 });
        if (p.recipient.status === "extracting") total += p.recipient.speed;
        void this.readStats(p).catch(() => {});
      });
      this.cb.onAggregateSpeed?.(total);
    }, 1000);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    document.removeEventListener("visibilitychange", this.wake);
    window.removeEventListener("online", this.wake);
    this.sig.send({ kind: "bye", beam: this.beamId, from: this.selfId });
    const peers = [...this.peers.values()];
    peers.forEach((p) => {
      sendCtrl(p.channel, { t: "host-left" });
      this.releaseWaiters(p);
    });
    this.peers.clear();
    setTimeout(() => {
      peers.forEach((p) => closePeer(p.pc, p.channel));
      this.sig.close();
    }, 150); // let the goodbye leave before tearing everything down
  }
}

/* ---------------------------------------------------------------------------- */

/* Callbacks: onManifest(manifest) · onState("connecting" | "connected" |
   "reconnecting" | "unreachable" | "closed") · onProgress({ files, speed }) ·
   onFileComplete(id, blob | null) · onFileError(id, message) */
export class BeamReceiver {
  constructor(beamId, selfId, cb = {}) {
    this.beamId = beamId;
    this.selfId = selfId;
    this.cb = cb;
    this.closed = false;
    this.link = null; // the current connection attempt
    this.files = new Map(); // id -> file being received
    this.sinks = new Map(); // id -> spool-like target chosen by the user
    this.requested = new Set(); // ids asked for on this connection
    this.manifest = null;
    this.state = "";
    this.lastBytes = 0;
    this.speed = 0;

    this.sig = createSignaling(beamId, selfId);
    this.sig.onMessage((m) => void this.onSignal(m).catch(() => {}));
    this.sig.onOpen(() => this.join());
    this.wake = () => {
      if (document.visibilityState !== "visible" || this.closed) return;
      this.sig.reconnect();
      if (!this.connected) this.connect();
    };
    document.addEventListener("visibilitychange", this.wake);
    window.addEventListener("online", this.wake);
    this.ticker = setInterval(() => this.tick(), 250);
    this.connect();
  }

  get connected() {
    return this.link?.channel?.readyState === "open";
  }

  setState(state) {
    if (this.closed || this.state === state) return;
    this.state = state;
    this.cb.onState?.(state);
  }

  connect() {
    if (this.closed) return;
    const previous = this.link;
    if (previous) {
      clearTimeout(previous.timer);
      closePeer(previous.pc, previous.channel);
    }
    const link = {
      session: Math.random().toString(36).slice(2, 10),
      pc: null,
      channel: null,
      hostId: null,
      answer: null,
      pendingCandidates: [],
      current: null,
      startedAt: Date.now(),
      lastJoin: 0,
      timer: 0,
    };
    this.link = link;
    this.requested.clear();
    this.unreachableSince ||= Date.now();
    if (this.state !== "unreachable") this.setState(this.manifest ? "reconnecting" : "connecting");

    void getIceConfig().then((config) => {
      if (this.closed || this.link !== link) return;
      const pc = new RTCPeerConnection(config);
      link.pc = pc;
      pc.onicecandidate = (e) => {
        if (!e.candidate || !link.hostId || this.link !== link) return;
        this.sig.send({ kind: "ice", beam: this.beamId, from: this.selfId, to: link.hostId, session: link.session, candidate: e.candidate.toJSON() });
      };
      pc.ondatachannel = (e) => this.openChannel(link, e.channel);
      pc.onconnectionstatechange = () => {
        if (this.link !== link) return;
        clearTimeout(link.timer);
        if (pc.connectionState === "failed") this.connect();
        // "disconnected" often heals by itself; give it a moment.
        if (pc.connectionState === "disconnected") {
          link.timer = setTimeout(() => {
            if (this.link === link && pc.connectionState !== "connected") this.connect();
          }, DISCONNECT_GRACE);
        }
      };
      this.join();
    });
  }

  openChannel(link, channel) {
    if (this.link !== link) return;
    link.channel = channel;
    channel.binaryType = "arraybuffer";
    const opened = () => {
      if (this.link !== link || link.opened) return;
      link.opened = true;
      this.unreachableSince = 0;
      this.setState("connected");
      this.send({ t: "ready", v: 2 });
      void this.reportRegion();
      void this.requestFiles();
    };
    channel.onopen = opened;
    if (channel.readyState === "open") opened();
    channel.onmessage = (e) => {
      if (this.link === link && !this.closed) this.onData(link, e.data);
    };
    channel.onclose = () => {
      if (this.link === link && !this.closed) this.connect();
    };
  }

  join() {
    const { link } = this;
    if (this.closed || this.connected || !link?.pc) return;
    link.lastJoin = Date.now();
    this.sig.send({ kind: "join", beam: this.beamId, from: this.selfId, session: link.session });
  }

  // Heartbeat: repeat the join until the sender answers, restart an attempt
  // that got nowhere, and publish progress at a rate the screen can keep up with.
  tick() {
    const now = Date.now();
    if (!this.connected) {
      const { link } = this;
      const waited = now - this.unreachableSince;
      if (waited > UNREACHABLE_AFTER) this.setState("unreachable");
      if (link.answer && now - link.answeredAt > HANDSHAKE_TIMEOUT) this.connect();
      else if (!link.answer && now - link.lastJoin > (waited > UNREACHABLE_AFTER ? 5000 : 1500)) this.join();
    }
    const active = [...this.files.values()].filter((file) => !file.done);
    // A link can look open while nothing comes through any more (the sender's
    // tab was suspended, a network switched silently). Asking again on a fresh
    // one continues from the same byte. Our own naps and slow disks don't count.
    const waiting = active.filter((file) => !file.finishing && !file.failed);
    const expecting = this.connected && waiting.length > 0 && waiting.every((file) => file.received - file.pendingBytes === file.persisted);
    if (!expecting || now - (this.lastBeat || now) > 2000) this.lastHeard = now;
    this.lastBeat = now;
    if (expecting && now - this.lastHeard > SILENCE_LIMIT) this.connect();
    if (!active.length && !this.dirty) return;
    this.dirty = false;
    const files = [...this.files.values()];
    const received = files.reduce((sum, file) => sum + file.persisted, 0);
    const elapsed = (now - (this.lastTick || now)) / 1000;
    if (elapsed >= 0.4 || !this.lastTick) {
      const instant = elapsed > 0 ? Math.max(0, received - this.lastBytes) / elapsed : 0;
      this.speed = this.speed ? this.speed * 0.7 + instant * 0.3 : instant;
      this.lastBytes = received;
      this.lastTick = now;
    }
    if (!active.length) this.speed = 0;
    this.cb.onProgress?.({
      files: Object.fromEntries(files.map((file) => [file.id, file.size ? Math.min(1, file.persisted / file.size) : Number(file.done)])),
      speed: this.speed,
    });
    // Only when something new arrived. After a lost packet the browser resends
    // once the line has been quiet for a moment; steady chatter from this side
    // keeps restarting that timer and the transfer never recovers.
    if (active.length && received !== this.reported && now - (this.reportedAt || 0) >= 450) {
      this.reported = received;
      this.reportedAt = now;
      this.send({ t: "progress", received, total: files.reduce((sum, file) => sum + file.size, 0) });
    }
  }

  async onSignal(m) {
    if (this.closed || m.beam !== this.beamId) return;
    const { link } = this;
    if (m.kind === "hello") {
      this.join();
      return;
    }
    // Messages from an earlier attempt must not touch this one.
    if (!link?.pc || (m.session && m.session !== link.session)) return;
    if (m.kind === "offer" && m.to === this.selfId) {
      if (link.pc.remoteDescription || link.hostId) {
        // The sender repeats its offer when our answer never arrived.
        if (link.answer) this.sendAnswer(link);
        return;
      }
      link.hostId = m.from;
      this.hostId = m.from;
      await link.pc.setRemoteDescription(new RTCSessionDescription(m.sdp));
      const answer = await link.pc.createAnswer();
      await link.pc.setLocalDescription(answer);
      link.answer = answer;
      link.answeredAt = Date.now();
      this.sendAnswer(link);
      await drainCandidates(link);
    } else if (m.kind === "ice" && m.to === this.selfId) {
      if (m.candidate) await addCandidate(link, m.candidate);
    } else if (m.kind === "bye" && m.__id && m.from === this.hostId) {
      this.end();
    }
  }

  sendAnswer(link) {
    this.sig.send({ kind: "answer", beam: this.beamId, from: this.selfId, to: link.hostId, session: link.session, sdp: link.answer });
  }

  send(msg) {
    return sendCtrl(this.link?.channel, msg);
  }

  /** Save a file into something the user picked instead of temporary storage. */
  setSink(fileId, sink) {
    this.sinks.set(fileId, sink);
  }

  /** Ask for files. Repeated calls simply join the line. */
  extract(fileIds) {
    for (const id of fileIds) {
      const meta = this.manifest?.files.find((file) => file.id === id);
      if (!meta || (this.files.has(id) && !this.files.get(id).failed)) continue;
      this.files.set(id, {
        id,
        name: meta.name,
        size: meta.size,
        mime: meta.mime,
        spool: null,
        received: 0,
        persisted: 0,
        pending: [],
        pendingBytes: 0,
        chain: Promise.resolve(),
        finishing: false,
        done: false,
        failed: false,
      });
    }
    void this.requestFiles();
  }

  /** Everything unfinished, from the byte we already have. */
  async requestFiles() {
    const { link } = this;
    if (!this.connected || this.requested.size) return;
    const files = [...this.files.values()].filter((file) => !file.finishing && !file.failed);
    if (!files.length) return;
    files.forEach((file) => this.requested.add(file.id));
    // Bytes that arrived but were not on disk yet when the link dropped.
    await Promise.all(files.map((file) => {
      this.flush(file);
      return file.chain;
    }));
    if (this.link !== link || !this.connected) return;
    const offsets = {};
    files.forEach((file) => {
      file.received = file.persisted;
      offsets[file.id] = file.persisted;
    });
    this.send({ t: "extract", fileIds: files.map((file) => file.id), offsets });
  }

  onData(link, data) {
    this.lastHeard = Date.now();
    if (typeof data !== "string") {
      const file = link.current;
      if (!file || file.done || file.failed) return;
      const bytes = new Uint8Array(data);
      file.pending.push(bytes);
      file.pendingBytes += bytes.byteLength;
      file.received += bytes.byteLength;
      if (file.pendingBytes >= WRITE_BLOCK || file.received >= file.size) this.flush(file);
      return;
    }
    const msg = parse(data);
    if (!msg) return;
    if (msg.t === "manifest") {
      this.manifest = msg.manifest;
      this.cb.onManifest?.(msg.manifest);
    } else if (msg.t === "file-begin") {
      const file = this.files.get(msg.id);
      link.current = file || null;
      if (file) {
        file.received = Number(msg.offset) || 0;
        if (file.received < file.persisted && !this.sinks.has(file.id)) {
          // A sender without resume support starts over: so do we.
          void file.spool?.abort?.();
          file.spool = null;
        }
        file.persisted = file.received;
      }
    } else if (msg.t === "file-end") {
      const file = this.files.get(msg.id);
      if (link.current === file) link.current = null;
      if (file) void this.finishFile(file);
    } else if (msg.t === "file-missing") {
      const file = this.files.get(msg.id);
      if (link.current === file) link.current = null;
      if (file) this.failFile(file, "The sender no longer shares this file");
    } else if (msg.t === "host-left" || msg.t === "kicked") {
      this.end();
    }
  }

  flush(file) {
    if (!file.pendingBytes) return;
    const parts = file.pending;
    const size = file.pendingBytes;
    const position = file.received - size;
    file.pending = [];
    file.pendingBytes = 0;
    file.chain = file.chain.then(async () => {
      if (file.failed) return;
      file.spool ||= this.sinks.get(file.id) || await createSpool(file.mime);
      let block = parts[0];
      if (parts.length > 1) {
        block = new Uint8Array(size);
        let at = 0;
        for (const part of parts) {
          block.set(part, at);
          at += part.byteLength;
        }
      }
      await file.spool.write(block, position);
      file.persisted = position + size;
      this.send({ t: "chunk-ack", id: file.id, offset: file.persisted });
    }).catch((error) => {
      const full = error?.name === "QuotaExceededError";
      this.failFile(file, full ? "This device is out of storage space" : "The file could not be saved on this device");
    });
  }

  failFile(file, message) {
    if (file.failed || file.done) return;
    file.failed = true;
    file.pending = [];
    file.pendingBytes = 0;
    this.requested.delete(file.id);
    this.sinks.delete(file.id);
    void file.spool?.abort?.();
    this.send({ t: "file-error", id: file.id, error: message });
    this.cb.onFileError?.(file.id, message);
    this.settle();
  }

  async finishFile(file) {
    this.flush(file);
    await file.chain;
    if (file.failed || file.finishing) return;
    if (file.persisted !== file.size) {
      this.failFile(file, "The file arrived incomplete");
      return;
    }
    file.finishing = true;
    try {
      file.spool ||= this.sinks.get(file.id) || await createSpool(file.mime);
      const blob = await file.spool.finish(file.name.split("/").pop());
      file.done = true;
      this.sinks.delete(file.id);
      this.dirty = true;
      this.send({ t: "file-stored", id: file.id });
      this.requested.delete(file.id);
      this.cb.onFileComplete?.(file.id, blob || null);
      this.settle();
    } catch {
      this.failFile(file, "The file could not be saved on this device");
    }
  }

  settle() {
    if (this.requested.size) return;
    if ([...this.files.values()].every((file) => file.done || file.failed)) this.send({ t: "complete" });
    else void this.requestFiles();
  }

  // Best-effort geo from a free IP API, shared with the host so it can show
  // roughly where each recipient is. Fails silently.
  async reportRegion() {
    try {
      if (this.region === undefined) {
        const d = await (await fetch("https://ipwho.is/")).json();
        this.region = d?.success !== false ? [d.city, d.country_code].filter(Boolean).join(", ") : "";
      }
      if (this.region) this.send({ t: "meta", region: this.region });
    } catch {
      /* offline / blocked — no region shown */
    }
  }

  // The sender stopped: there is nothing left to reconnect to.
  end() {
    this.setState("closed");
    this.shutdown();
  }

  close() {
    if (!this.closed) this.sig.send({ kind: "bye", beam: this.beamId, from: this.selfId });
    this.shutdown();
  }

  shutdown() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.ticker);
    clearTimeout(this.link?.timer);
    document.removeEventListener("visibilitychange", this.wake);
    window.removeEventListener("online", this.wake);
    closePeer(this.link?.pc, this.link?.channel);
    for (const file of this.files.values()) if (!file.done) void file.spool?.abort?.();
    setTimeout(() => this.sig.close(), 150); // let "bye" leave first
  }
}

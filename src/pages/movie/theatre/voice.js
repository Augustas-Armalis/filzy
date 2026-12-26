/*
  Talking in the hall. Voices travel between the browsers themselves, never
  through AFilm, and each one comes from the seat its owner sits in: next to you
  it is clear, across the hall you have to shout. Nothing is recorded.

  The line to the room (party.js) only carries the few short notes two browsers
  need to find each other. Of every pair the one with the smaller id calls.
*/
const NEAR = 12;
const HEAD = 1.2;

async function servers(api) {
  try {
    const found = (await (await fetch(`${api}/turn`)).json()).iceServers;
    const list = [found].flat().filter((entry) => entry?.urls);
    // Through the relay nobody learns anybody's address.
    if (list.some((entry) => entry.credential)) return { iceServers: list, iceTransportPolicy: "relay" };
  } catch { /* Then the browsers try to reach each other directly. */ }
  return { iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }] };
}

export class Voice {
  constructor(line, { onLevel, onMic } = {}) {
    Object.assign(this, { line, onLevel, onMic });
    this.peers = new Map();
    this.people = [];
    this.spots = new Map();
    this.mic = null;
    this.meter = window.setInterval(() => this.measure(), 110);
  }

  // Call from a press: browsers keep sound shut until then.
  wake() {
    if (!this.context) {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return;
      this.context = new Context({ latencyHint: "interactive" });
      // Shouting must not hurt.
      this.out = new DynamicsCompressorNode(this.context, { threshold: -14, knee: 8, ratio: 8, attack: 0.004, release: 0.2 });
      this.out.connect(this.context.destination);
    }
    if (this.context.state === "suspended") this.context.resume().catch(() => {});
  }

  nudge() { if (this.context?.state === "suspended") this.context.resume().catch(() => {}); }

  async talk(on) {
    if (!on) {
      this.mic?.getTracks().forEach((track) => track.stop());
      this.mic = null; this.own = null;
      for (const peer of this.peers.values()) peer.sender?.replaceTrack(null).catch(() => {});
      this.onMic?.(false);
      this.match();
      return true;
    }
    this.wake();
    try {
      // The browser takes the film's sound out again, so friends hear you and not the film twice.
      this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false, channelCount: 1 } });
    } catch { return false; }
    const [track] = this.mic.getAudioTracks();
    track.addEventListener("ended", () => { if (this.mic) this.talk(false); });
    if (this.context) { this.own = new AnalyserNode(this.context, { fftSize: 512 }); this.context.createMediaStreamSource(this.mic).connect(this.own); }
    for (const peer of this.peers.values()) peer.sender?.replaceTrack(track).catch(() => {});
    this.onMic?.(true);
    this.match();
    return true;
  }

  // Who is here, and where their heads are: id, x, y, z, mic.
  gather(people, you) {
    this.people = people; this.you = you;
    this.spots = new Map(people.map((person) => [person.id, person]));
    for (const [id, peer] of this.peers) { const spot = this.spots.get(id); if (spot && peer.place) this.put(peer.place, spot); }
    this.match();
  }

  // A pair talks when one of them has the microphone on. In a full hall a voice
  // reaches the people nearest to it.
  wanted() {
    const me = this.spots.get(this.you);
    if (!me) return new Set();
    const others = this.people.filter((person) => person.id !== this.you && (person.mic || this.mic));
    const far = (person) => Math.hypot(person.x - me.x, person.y - me.y, person.z - me.z);
    return new Set(others.sort((a, b) => far(a) - far(b)).slice(0, NEAR).map((person) => person.id));
  }
  match() {
    const wanted = this.wanted();
    for (const [id, peer] of this.peers) {
      if (!this.spots.has(id)) { this.drop(id); continue; }
      // Whoever called also hangs up, so the two never disagree.
      if (!peer.caller) continue;
      if (wanted.has(id)) { window.clearTimeout(peer.parting); peer.parting = 0; continue; }
      // Not at once: somebody who only pauses for breath stays connected.
      peer.parting ||= window.setTimeout(() => { this.line.signal(id, { bye: true }); this.drop(id); }, 20_000);
    }
    for (const id of wanted) if (!this.peers.has(id) && this.you < id) this.call(id);
  }

  async open(id) {
    this.setup ||= servers(this.line.api);
    const setup = await this.setup;
    // The relay's key lasts an hour.
    window.clearTimeout(this.stale);
    this.stale = window.setTimeout(() => { this.setup = null; }, 40 * 60_000);
    if (this.closed || this.peers.has(id)) return this.peers.get(id);
    const pc = new RTCPeerConnection(setup);
    const peer = { pc, early: [] };
    this.peers.set(id, peer);
    pc.onicecandidate = ({ candidate }) => { if (candidate) this.line.signal(id, { ice: candidate.toJSON() }); };
    pc.ontrack = ({ track, streams }) => this.hear(id, peer, streams[0] || new MediaStream([track]));
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") { if (peer.caller) pc.restartIce(); else this.drop(id); }
      if (pc.connectionState === "closed") this.drop(id);
    };
    return peer;
  }
  async call(id) {
    const peer = await this.open(id);
    if (!peer || peer.caller) return;
    peer.caller = true;
    const { pc } = peer;
    pc.onnegotiationneeded = async () => {
      try { await pc.setLocalDescription(); this.line.signal(id, { sdp: pc.localDescription.toJSON() }); } catch { /* The next try sorts it out. */ }
    };
    peer.sender = pc.addTransceiver("audio", { direction: "sendrecv" }).sender;
    if (this.mic) peer.sender.replaceTrack(this.mic.getAudioTracks()[0]).catch(() => {});
  }

  async signal(from, note) {
    try {
      if (note.bye) { this.drop(from); return; }
      if (!this.spots.has(from)) return;
      if (note.sdp?.type === "offer") {
        // Only the smaller id calls, so an offer from the other side is a mistake.
        if (from > this.you || (!this.peers.has(from) && this.peers.size >= 40)) return;
        const peer = this.peers.get(from) || await this.open(from);
        const { pc } = peer;
        await pc.setRemoteDescription(note.sdp);
        const [line] = pc.getTransceivers();
        line.direction = "sendrecv";
        peer.sender = line.sender;
        if (this.mic) await peer.sender.replaceTrack(this.mic.getAudioTracks()[0]);
        await pc.setLocalDescription();
        this.line.signal(from, { sdp: pc.localDescription.toJSON() });
        peer.early.splice(0).forEach((ice) => pc.addIceCandidate(ice).catch(() => {}));
        return;
      }
      const peer = this.peers.get(from);
      if (!peer) return;
      if (note.sdp?.type === "answer") { await peer.pc.setRemoteDescription(note.sdp); peer.early.splice(0).forEach((ice) => peer.pc.addIceCandidate(ice).catch(() => {})); }
      if (note.ice) { if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(note.ice); else peer.early.push(note.ice); }
    } catch { /* A note that came too late or twice. */ }
  }

  put(place, { x, y, z }) {
    const now = this.context.currentTime;
    place.positionX.setTargetAtTime(x, now, 0.05); place.positionY.setTargetAtTime(y + HEAD, now, 0.05); place.positionZ.setTargetAtTime(z, now, 0.05);
  }
  hear(id, peer, stream) {
    this.wake();
    if (!this.context || peer.place) return;
    // Chrome only lets a call's sound into a sound graph while an element plays it too.
    peer.element = new Audio();
    peer.element.muted = true;
    peer.element.srcObject = stream;
    peer.element.play().catch(() => {});
    peer.source = this.context.createMediaStreamSource(stream);
    peer.level = new AnalyserNode(this.context, { fftSize: 512 });
    peer.place = new PannerNode(this.context, { panningModel: "HRTF", distanceModel: "inverse", refDistance: 1.4, rolloffFactor: 1.15, maxDistance: 80 });
    const spot = this.spots.get(id);
    if (spot) this.put(peer.place, spot);
    // Without the browser's own levelling a voice arrives quiet.
    peer.source.connect(peer.level);
    peer.source.connect(new GainNode(this.context, { gain: 2.6 })).connect(peer.place).connect(this.out);
  }

  // Somebody is up and flying: their voice moves with them.
  move(id, { x, y, z }) {
    const spot = this.spots?.get(id);
    if (!spot || Math.abs(spot.x - x) + Math.abs(spot.y - y) + Math.abs(spot.z - z) < 0.05) return;
    Object.assign(spot, { x, y, z });
    const place = this.peers.get(id)?.place;
    if (place) this.put(place, spot);
  }
  // Popcorn landing on a head, heard from where it happened.
  pop({ x, y, z }) {
    if (this.context?.state !== "running") return;
    const length = Math.floor(this.context.sampleRate * 0.05);
    const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2;
    const source = new AudioBufferSourceNode(this.context, { buffer });
    const place = new PannerNode(this.context, { panningModel: "HRTF", distanceModel: "inverse", refDistance: 1.4, rolloffFactor: 1.15, maxDistance: 80, positionX: x, positionY: y, positionZ: z });
    source.connect(new BiquadFilterNode(this.context, { type: "bandpass", frequency: 1500, Q: 0.9 })).connect(new GainNode(this.context, { gain: 0.6 })).connect(place).connect(this.out);
    source.start();
  }

  // Your own ears: where they are and where the nose points.
  listen({ x, y, z }, yaw, pitch = 0) {
    if (!this.context) return;
    const ears = this.context.listener;
    const front = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
    const now = this.context.currentTime;
    if (ears.positionX) {
      [[ears.positionX, x], [ears.positionY, y], [ears.positionZ, z], [ears.forwardX, front[0]], [ears.forwardY, front[1]], [ears.forwardZ, front[2]]].forEach(([knob, value]) => knob.setTargetAtTime(value, now, 0.04));
    } else { ears.setPosition(x, y, z); ears.setOrientation(...front, 0, 1, 0); }
  }

  measure() {
    if (!this.context || !this.onLevel) return;
    const loud = (meter) => {
      if (!meter) return 0;
      this.wave ||= new Float32Array(512);
      meter.getFloatTimeDomainData(this.wave);
      let sum = 0;
      for (const value of this.wave) sum += value * value;
      return Math.min(1, Math.max(0, (Math.sqrt(sum / this.wave.length) - 0.006) * 14));
    };
    for (const [id, peer] of this.peers) this.onLevel(id, loud(peer.level));
    if (this.you) this.onLevel(this.you, this.mic ? loud(this.own) : 0);
  }

  drop(id) {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.peers.delete(id);
    window.clearTimeout(peer.parting);
    peer.pc.onconnectionstatechange = null;
    peer.pc.close();
    peer.source?.disconnect(); peer.place?.disconnect();
    if (peer.element) peer.element.srcObject = null;
    this.onLevel?.(id, 0);
  }
  close() {
    this.closed = true;
    window.clearInterval(this.meter);
    window.clearTimeout(this.stale);
    for (const id of [...this.peers.keys()]) this.drop(id);
    this.mic?.getTracks().forEach((track) => track.stop());
    this.mic = null;
    this.context?.close().catch(() => {});
  }
}

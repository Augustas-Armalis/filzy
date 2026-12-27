/*
  Cinema sound. The film's sound belongs to another site, so this page cannot
  change it. Chrome can lend a page the sound of its own tab, once you allow it.
  The film itself plays on untouched, and a cinema is laid over it: its bass much
  louder, a note an octave deeper, the overtones that let small speakers suggest
  it, more speakers behind the screen and the echo of the room. All of it moves
  with you through the hall. Nothing is recorded and nothing leaves the browser.

  The same loan carries a small picture of the tab. A few times a second the
  part with the film is shrunk to a handful of colours, and those light the hall.
*/
import { lightOf } from "@/pages/movie/theatre/colors";

export const CINEMA = typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getDisplayMedia) && /Chrome\/\d/.test(navigator.userAgent) && !/Mobile|Android/.test(navigator.userAgent);

// Seconds until the echo is gone, and how far the nearest walls are.
export const ECHO = { vilnia: { long: 0.9, near: 0.017 }, colossus: { long: 1.5, near: 0.026 }, noir: { long: 0.5, near: 0.013 }, palace: { long: 1.2, near: 0.019 } };
const WET = 0.11;

// The sound of a clap in the hall: a few clear walls, then a tail that gets
// darker as it fades. Its total strength is always the same.
export function clap(rate, { long, near }, random = Math.random) {
  const length = Math.round(rate * (long + near));
  return [0, 1].map((side) => {
    const data = new Float32Array(length);
    let soft = 0;
    for (let i = Math.round(near * rate); i < length; i += 1) {
      const t = i / rate - near;
      const dull = 0.55 - 0.42 * Math.min(1, t / long);
      soft += (random() * 2 - 1 - soft) * dull;
      data[i] = soft * Math.exp((-6.9 * t) / long) * Math.min(1, t / 0.012);
    }
    [1, 1.62, 2.37, 3.1].forEach((step, index) => { const at = Math.round((near * step + side * 0.0017 * (index + 1)) * rate); if (at < length) data[at] += (0.9 - index * 0.17) * (index % 2 ? -1 : 1); });
    const strength = Math.sqrt(data.reduce((sum, value) => sum + value * value, 0));
    return data.map((value) => (value / strength) * WET);
  });
}

function watch(stream, spot, onLight) {
  const video = document.createElement("video");
  video.muted = true; video.playsInline = true;
  video.srcObject = new MediaStream(stream.getVideoTracks());
  video.play().catch(() => {});
  const canvas = document.createElement("canvas");
  canvas.width = 64; canvas.height = 36;
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  const timer = window.setInterval(() => {
    const box = spot();
    if (!box?.width || !video.videoWidth || document.hidden) return;
    const [across, down] = [video.videoWidth / window.innerWidth, video.videoHeight / window.innerHeight];
    const [left, top] = [Math.max(0, box.left), Math.max(0, box.top)];
    const [width, height] = [Math.min(window.innerWidth, box.right) - left, Math.min(window.innerHeight, box.bottom) - top];
    if (width < 8 || height < 8) return;
    pen.drawImage(video, left * across, top * down, width * across, height * down, 0, 0, 64, 36);
    onLight({ zones: lightOf(pen.getImageData(0, 0, 64, 36).data, 64, 36), canvas, gain: 1.6 });
  }, 130);
  return () => { window.clearInterval(timer); video.srcObject = null; };
}

/*
  Two small sound machines.

  "af-octave" plays a note an octave below the one that goes in: the wave is
  flipped over at every second swing, the way bass pedals have always done it.

  "af-desk" is the mixing desk. Whatever this page plays comes back in with the
  borrowed sound a moment later. The desk remembers what it played and takes it
  out again, so what is added can be far louder than the film's own and never
  feeds itself. Browsers shift that moment by a few samples now and then, so the
  desk keeps comparing its neighbours and follows within a blink. Its last step
  holds every peak just under full strength.
*/
const MACHINES = `registerProcessor("af-octave", class extends AudioWorkletProcessor {
  constructor() { super(); this.sign = 1; this.armed = false; this.size = 0; }
  process([[input]], [[output]]) {
    if (!input) return true;
    for (let i = 0; i < input.length; i += 1) {
      const value = input[i];
      this.size += (Math.abs(value) - this.size) * 0.004;
      const edge = this.size * 0.3 + 0.00002;
      if (this.armed && value > edge) { this.sign = -this.sign; this.armed = false; } else if (value < -edge) this.armed = true;
      output[i] = value * this.sign;
    }
    return true;
  }
});
registerProcessor("af-desk", class extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: "level", defaultValue: 0, minValue: 0, maxValue: 1, automationRate: "k-rate" }]; }
  constructor() {
    super();
    this.size = 32768; this.at = 0; this.delay = 0; this.hold = 1; this.probe = 0; this.kept = null; this.soft = 0;
    this.played = [new Float32Array(this.size), new Float32Array(this.size)];
    this.ahead = [new Float32Array(256), new Float32Array(256)];
    this.reach = 48; this.left = new Float64Array(97); this.trust = 1; this.lost = 0; this.was = 0; this.step = new Float32Array(128);
    this.port.onmessage = ({ data }) => {
      if (data.delay != null) { this.delay = data.delay; this.left.fill(0); this.lost = 0; this.trust = 1; }
      if (data.listen) { this.kept = { heard: new Float32Array(data.listen), sent: new Float32Array(data.listen), at: 0 }; this.probe = data.probe ? data.listen : 0; }
    };
  }
  // Only the steps between samples count, they tell neighbours apart best.
  follow(heard) {
    if (!heard) return;
    const { played: [own], left, reach, step } = this;
    const mask = this.size - 1;
    const start = this.at - 128;
    let [all, mine] = [0, 0];
    for (let i = 0; i < 128; i += 1) { step[i] = heard[i] - this.was; this.was = heard[i]; all += step[i] * step[i]; }
    for (let k = 0; k <= reach * 2; k += 1) {
      const from = start - this.delay - k + reach;
      let off = 0;
      let before = own[from - 1 & mask];
      for (let i = 0; i < 128; i += 1) { const now = own[from + i & mask]; const miss = step[i] - (now - before); off += miss * miss; before = now; if (k === reach) mine += now * now; }
      left[k] = left[k] * 0.72 + off;
    }
    if (mine < 1e-8) { this.lost = 0; return; }
    let best = reach;
    for (let k = 0; k <= reach * 2; k += 1) if (left[k] < left[best]) best = k;
    if (best !== reach && left[best] < left[reach] * 0.4) { this.delay += best - reach; left.fill(left[best]); this.lost = 0; return; }
    // Taking it out makes things louder: the moment is somewhere else entirely.
    this.lost = left[reach] * 0.28 > all * 1.5 + 1e-9 ? this.lost + 1 : 0;
    if (this.lost > 5) { this.lost = 0; this.trust = 0; this.delay = 0; this.port.postMessage({ lost: true }); }
  }
  process([heard, mix], [clean, out], { level }) {
    const mask = this.size - 1;
    const loud = level[0] * this.trust;
    for (let i = 0; i < 128; i += 1) {
      const back = this.at - this.delay & mask;
      for (let side = 0; side < 2; side += 1) {
        const value = (heard[side] || heard[0])?.[i] || 0;
        clean[side][i] = this.delay ? value - this.played[side][back] : value;
      }
      // Peaks are seen a few milliseconds early, so they are lowered and not cut off.
      const spot = this.at & 255;
      let peak = 0;
      for (let side = 0; side < 2; side += 1) { this.ahead[side][spot] = ((mix[side] || mix[0])?.[i] || 0) * loud; peak = Math.max(peak, Math.abs(this.ahead[side][spot])); }
      const room = peak > 0.82 ? 0.82 / peak : 1;
      this.hold = room < this.hold ? this.hold + (room - this.hold) * 0.045 : this.hold + (1 - this.hold) * 0.00012;
      let hum = 0;
      if (this.probe > 0) { this.probe -= 1; this.soft += (Math.random() * 2 - 1 - this.soft) * 0.5; hum = this.soft * 0.004; }
      for (let side = 0; side < 2; side += 1) {
        const value = Math.max(-0.95, Math.min(0.95, this.ahead[side][(spot + 80) & 255] * this.hold)) + hum;
        out[side][i] = value; this.played[side][this.at & mask] = value;
      }
      if (this.kept) {
        const { kept } = this;
        kept.heard[kept.at] = heard[0]?.[i] || 0; kept.sent[kept.at] = out[0][i]; kept.at += 1;
        if (kept.at === kept.heard.length) { this.port.postMessage({ heard: kept.heard, sent: kept.sent }, [kept.heard.buffer, kept.sent.buffer]); this.kept = null; }
      }
      this.at += 1;
    }
    if (this.delay) this.follow(heard[0]);
    return true;
  }
});`;

// How many samples later "sent" shows up in "heard", and how alike the two are there (1 is a perfect copy).
// Films are loud where notes are low, so only the steps between samples are compared.
const steps = (data) => { for (let round = 0; round < 2; round += 1) data = data.map((value, i) => (i ? value - data[i - 1] : 0)); return data; };
export function lagOf(heardAll, sentAll, { from = 256, to = 9000, length = 16384 } = {}) {
  const [heard, sent] = [steps(heardAll), steps(sentAll)];
  const start = Math.min(to, sent.length - length);
  let best = { lag: 0, alike: 0 };
  let [sum, count] = [0, 0];
  for (let lag = from; lag < Math.min(to, start); lag += 1) {
    let hit = 0;
    for (let i = 0; i < length; i += 1) hit += heard[start + i] * sent[start + i - lag];
    sum += hit * hit; count += 1;
    if (hit > best.hit || !best.hit) best = { lag, hit };
  }
  let own = 0;
  for (let i = 0; i < length; i += 1) own += sent[start + i - best.lag] ** 2;
  return { lag: best.lag, alike: own > 0 ? best.hit / own : 0, sure: count && sum ? best.hit / Math.sqrt(sum / count) : 0 };
}

/*
  Everything that is added to the film, which itself is never touched. "bass" and
  "power" are the two dials, from 0 to 1. Until the desk knows how late its own
  sound comes back, everything that could go round stays far below full strength.
*/
export async function effects(context, source) {
  const node = (kind, values = {}) => { const made = context[`create${kind}`](); Object.entries(values).forEach(([name, value]) => { if (made[name] instanceof AudioParam) made[name].value = value; else made[name] = value; }); return made; };
  // Two of the same filter in a row cut twice as steeply.
  const steep = (from, type, frequency) => from.connect(node("BiquadFilter", { type, frequency, Q: 0.71 })).connect(node("BiquadFilter", { type, frequency, Q: 0.71 }));
  const code = URL.createObjectURL(new Blob([MACHINES], { type: "text/javascript" }));
  await context.audioWorklet.addModule(code).finally(() => URL.revokeObjectURL(code));
  const desk = new AudioWorkletNode(context, "af-desk", { numberOfInputs: 2, numberOfOutputs: 2, outputChannelCount: [2, 2], channelCount: 2, channelCountMode: "explicit" });
  const clean = node("Gain");
  const mix = node("Gain");
  source.connect(desk, 0, 0);
  desk.connect(clean, 0);
  desk.connect(context.destination, 1);
  // A loop needs a moment of delay somewhere, this is the shortest there is.
  mix.connect(node("Delay", { delayTime: 128 / context.sampleRate })).connect(desk, 0, 1);
  const mono = node("Gain", { channelCount: 1, channelCountMode: "explicit" });
  clean.connect(mono);

  // Bass has no direction, the rest of what is added has: it comes from the screen.
  const bass = node("Gain", { gain: 1 });
  const air = node("Gain", { gain: 1 });
  const side = node("StereoPanner", { pan: 0 });
  // Sound from behind you is duller.
  const dull = node("BiquadFilter", { type: "lowpass", frequency: 16_000, Q: 0.5 });
  bass.connect(mix);
  air.connect(dull).connect(side).connect(mix);

  const deep = node("Gain", { gain: 0 });
  const sub = node("Gain", { gain: 0 });
  const punch = node("Gain", { gain: 0 });
  const body = node("Gain", { gain: 0 });
  const front = node("Gain", { gain: 0 });
  steep(mono, "lowpass", 105).connect(deep).connect(bass);
  const below = new AudioWorkletNode(context, "af-octave", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
  steep(steep(mono, "highpass", 52), "lowpass", 104).connect(below);
  steep(steep(below, "lowpass", 52), "highpass", 22).connect(sub).connect(bass);
  const curve = Float32Array.from({ length: 2049 }, (_, i) => { const x = i / 1024 - 1; return Math.tanh(x * 5) * 0.5 + 0.32 * Math.abs(Math.tanh(x * 4)); });
  const driven = steep(steep(mono, "lowpass", 92), "highpass", 38).connect(node("Gain", { gain: 2.4 })).connect(node("WaveShaper", { curve, oversample: "2x" }));
  steep(driven, "highpass", 112).connect(node("BiquadFilter", { type: "lowpass", frequency: 290, Q: 0.6 })).connect(punch).connect(air);
  // The weight of voices, engines and drums.
  steep(steep(clean, "highpass", 120), "lowpass", 330).connect(body).connect(air);
  // The row of speakers behind the screen: the film again, from a few places at once.
  const row = steep(clean, "highpass", 340).connect(node("BiquadFilter", { type: "lowpass", frequency: 9000, Q: 0.5 }));
  [[0, 0.5], [0.0071, 0.3], [0.0133, 0.2]].forEach(([delayTime, gain]) => row.connect(node("Delay", { delayTime })).connect(node("Gain", { gain })).connect(front));
  front.connect(air);

  const hall = node("Convolver", { normalize: false });
  const wet = node("Gain", { gain: 1 });
  clean.connect(node("BiquadFilter", { type: "highpass", frequency: 190, Q: 0.5 })).connect(hall).connect(wet).connect(air);
  const sizeTo = (id) => { const sides = clap(context.sampleRate, ECHO[id] || ECHO.vilnia); const buffer = context.createBuffer(2, sides[0].length, context.sampleRate); sides.forEach((data, channel) => buffer.copyToChannel(data, channel)); hall.buffer = buffer; };

  const to = (param, value, time = 0.12) => param.setTargetAtTime(value, context.currentTime, time);
  const dials = { bass: 0.8, power: 0.8 };
  let free = false;
  const settle = (time) => {
    // These do go round, so they are only this loud while the desk takes them out.
    to(deep.gain, free ? 0.4 + 4.2 * dials.bass : 0.35 * dials.bass, time);
    to(sub.gain, free ? 0.5 + 4 * dials.bass : 0.7 * dials.bass, time);
    to(punch.gain, free ? 0.3 + 0.8 * dials.bass : 0.3, time);
    to(body.gain, (free ? 1.35 : 0.2) * dials.power, time);
    to(front.gain, (free ? 1.5 : 0.2) * dials.power, time);
  };
  const dial = (next) => { Object.assign(dials, next); settle(0.1); };

  /*
    How late is our own sound? Asked with a whisper that lasts half a second. The
    desk follows small shifts by itself. When it loses the thread it falls silent
    at once, and the question is asked again.
  */
  let closed = false;
  let [lag, sure] = [0, 0];
  let waiting = null;
  const step = (on, time) => { free = on; settle(time); };
  const learn = async () => {
    step(false, 0.02);
    const told = await new Promise((resolve) => { waiting = resolve; desk.port.postMessage({ delay: 0, listen: 28_672, probe: true }); window.setTimeout(resolve, 2500); });
    waiting = null;
    if (closed) return;
    const found = told ? lagOf(told.heard, told.sent) : { sure: 0 };
    sure = found.sure;
    if (found.sure > 6.5 && found.alike > 0.4 && found.alike < 2.2) { lag = found.lag; desk.port.postMessage({ delay: lag }); step(true, 0.5); } else window.setTimeout(learn, 4000);
  };
  desk.port.onmessage = ({ data }) => { if (data.lost) learn(); else waiting?.(data); };

  /*
    Where you are in the hall. "turn" is how far the screen is to your right (1)
    or left (-1), "behind" how much it is at your back, "deep" how far down the
    hall you are, from the screen (0) to the back wall (1).
  */
  const place = ({ turn = 0, behind = 0, deep: down = 0.5 }) => {
    to(side.pan, Math.max(-0.9, Math.min(0.9, turn * 0.9)), 0.08);
    to(dull.frequency, 16_000 - 12_500 * behind, 0.1);
    // Up close the speakers hit you, at the back wall the room answers.
    to(bass.gain, 1.2 - 0.35 * down + Math.max(0, down - 0.8), 0.15);
    to(wet.gain, 0.6 + 0.8 * down, 0.15);
  };
  settle(0.01);
  const start = async () => { await learn(); if (!closed) to(desk.parameters.get("level"), 1, 0.35); };
  const stop = () => { closed = true; to(desk.parameters.get("level"), 0, 0.06); };
  return { start, stop, sizeTo, place, dial, state: () => ({ free, lag, sure }) };
}

export async function openCinema(room, { spot, onLight, onEnd, dials }) {
  const wish = {
    video: { width: { max: 480 }, height: { max: 300 }, frameRate: 10 },
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false },
    preferCurrentTab: true, selfBrowserSurface: "include", surfaceSwitching: "exclude", systemAudio: "exclude",
  };
  // Some browsers know only half of these wishes. Then a plain question is better than none.
  const stream = await navigator.mediaDevices.getDisplayMedia(wish).catch((error) => {
    if (["NotAllowedError", "NotReadableError", "AbortError", "InvalidStateError"].includes(error?.name)) throw error;
    return navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
  });
  const stop = () => stream.getTracks().forEach((track) => track.stop());
  const [heard] = stream.getAudioTracks();
  if (!heard) { stop(); return null; }
  const stopLight = watch(stream, spot, onLight);
  // At the borrowed sound's own speed nothing has to be converted on the way in.
  const context = new AudioContext({ latencyHint: "interactive", sampleRate: heard.getSettings().sampleRate || undefined });
  const source = context.createMediaStreamSource(new MediaStream([heard]));
  let closed = false;
  let sound = null;
  const close = () => { if (closed) return; closed = true; stopLight(); sound?.stop(); window.setTimeout(() => { stop(); context.close(); }, 320); };
  heard.addEventListener("ended", () => { close(); onEnd(); });
  try {
    sound = await effects(context, source);
    sound.sizeTo(room);
    sound.dial(dials || {});
    await context.resume();
    sound.start();
  } catch (error) { close(); throw error; }
  const { sizeTo, place, dial, state } = sound;
  return { sizeTo, place, dial, state, close };
}

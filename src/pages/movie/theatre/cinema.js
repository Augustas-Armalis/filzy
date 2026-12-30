/*
  Cinema sound. The film's sound belongs to another site, so this page cannot
  change it. Chrome can lend a page the sound of its own tab, once you allow it.
  The film itself plays on untouched, and a cinema is laid over it: more bass, a
  note an octave deeper, the overtones that let small speakers suggest it and the
  echo of the room. All of it moves with you through the hall. Nothing is recorded and nothing leaves the browser.

  The same loan carries a small picture of the tab. A few times a second the
  part with the film is shrunk to a handful of colours, and those light the hall.
*/
import { lightOf } from "@/pages/movie/theatre/colors";

export const CINEMA = typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getDisplayMedia) && /Chrome\/\d/.test(navigator.userAgent) && !/Mobile|Android/.test(navigator.userAgent);

// Seconds until the echo is gone, and how far the nearest walls are.
export const ECHO = { vilnia: { long: 1.3, near: 0.017 }, colossus: { long: 2.3, near: 0.028 }, noir: { long: 0.8, near: 0.013 }, palace: { long: 1.7, near: 0.02 } };
const WET = 0.24;

// The sound of a clap in the hall: a few clear walls, then a tail that gets
// darker as it fades. Its total strength is always the same.
export function clap(rate, { long, near }, random = Math.random) {
  const length = Math.round(rate * (long + near));
  return [0, 1].map((side) => {
    const data = new Float32Array(length);
    let soft = 0;
    for (let i = Math.round(near * rate); i < length; i += 1) {
      const t = i / rate - near;
      const dull = 0.7 - 0.45 * Math.min(1, t / long);
      soft += (random() * 2 - 1 - soft) * dull;
      data[i] = soft * Math.exp((-6.9 * t) / long) * Math.min(1, t / 0.012);
    }
    // The walls are measured against the tail, so a small hall does not ring more than a big one.
    const tail = Math.sqrt(data.reduce((sum, value) => sum + value * value, 0));
    [1, 1.62, 2.37, 3.1].forEach((step, index) => { const at = Math.round((near * step + side * 0.0017 * (index + 1)) * rate); if (at < length) data[at] += tail * (0.3 - index * 0.055) * (index % 2 ? -1 : 1); });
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
  Three small sound machines.

  "af-hit" lets the low notes through only while they really hit. The hum and
  hiss under a quiet scene is not something a cinema makes louder.

  "af-octave" plays a note an octave below the one that goes in: the wave is
  flipped over at every second swing, the way bass pedals have always done it.

  "af-desk" is the last step. It is silent while the film is silent, and it holds
  every peak just under full strength.
*/
const MACHINES = `registerProcessor("af-hit", class extends AudioWorkletProcessor {
  constructor() { super(); this.size = 0; this.open = 0; this.up = 1 / (0.008 * sampleRate); this.down = 1 / (0.16 * sampleRate); }
  process([[input]], [[output]]) {
    if (!input) return true;
    for (let i = 0; i < input.length; i += 1) {
      const loud = Math.abs(input[i]);
      this.size += (loud - this.size) * (loud > this.size ? this.up : this.down);
      const far = Math.max(0, Math.min(1, (this.size - 0.012) / 0.05));
      output[i] = input[i] * far * far * (3 - 2 * far);
    }
    return true;
  }
});
registerProcessor("af-octave", class extends AudioWorkletProcessor {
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
  static get parameterDescriptors() { return [{ name: "level", defaultValue: 0, minValue: 0, maxValue: 1, automationRate: "a-rate" }]; }
  constructor() {
    super();
    this.at = 0; this.hold = 1; this.film = 0; this.open = 0;
    this.ahead = [new Float32Array(256), new Float32Array(256)];
  }
  process([heard, mix], [out], { level }) {
    for (let i = 0; i < 128; i += 1) {
      const film = Math.max(Math.abs(heard[0]?.[i] || 0), Math.abs(heard[1]?.[i] || 0));
      this.film = Math.max(film, this.film * 0.99994);
      // Opens at once, closes slowly, so the end of an echo is never cut.
      const want = Math.max(0, Math.min(1, (this.film - 0.004) / 0.012));
      this.open += (want - this.open) * (want > this.open ? 0.004 : 0.00008);
      const loud = this.open * (level.length > 1 ? level[i] : level[0]);
      const spot = this.at & 255;
      let peak = 0;
      for (let side = 0; side < 2; side += 1) { this.ahead[side][spot] = ((mix[side] || mix[0])?.[i] || 0) * loud; peak = Math.max(peak, Math.abs(this.ahead[side][spot])); }
      // Peaks are seen a few milliseconds early, so they are lowered and not cut off.
      const room = peak > 0.82 ? 0.82 / peak : 1;
      this.hold = room < this.hold ? this.hold + (room - this.hold) * 0.045 : this.hold + (1 - this.hold) * 0.00012;
      for (let side = 0; side < 2; side += 1) out[side][i] = Math.max(-0.95, Math.min(0.95, this.ahead[side][(spot + 80) & 255] * this.hold));
      this.at += 1;
    }
    return true;
  }
});`;

/*
  Everything that is added to the film, which itself is never touched. "bass" and
  "power" are the two dials, from 0 to 1.

  Whatever this page plays comes back in with the borrowed sound a moment later.
  So every note is sent out weaker than it came in: each time round it is weaker
  still, it dies away like an echo and can never build up into a rumble. The deep
  octave and the overtones may be louder, because they come back as other notes
  than the ones they are made from, and the steep filters keep it that way. cinema.js never makes a sound
  of its own, no test tones and no noise.
*/
export async function effects(context, source, out = context.destination) {
  const node = (kind, values = {}) => { const made = context[`create${kind}`](); Object.entries(values).forEach(([name, value]) => { if (made[name] instanceof AudioParam) made[name].value = value; else made[name] = value; }); return made; };
  // Two of the same filter in a row cut twice as steeply.
  const steep = (from, type, frequency) => from.connect(node("BiquadFilter", { type, frequency, Q: -3.01 })).connect(node("BiquadFilter", { type, frequency, Q: -3.01 }));
  const machine = (name) => new AudioWorkletNode(context, name, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
  const code = URL.createObjectURL(new Blob([MACHINES], { type: "text/javascript" }));
  await context.audioWorklet.addModule(code).finally(() => URL.revokeObjectURL(code));
  const desk = new AudioWorkletNode(context, "af-desk", { numberOfInputs: 2, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: "explicit" });
  const mix = node("Gain");
  source.connect(desk, 0, 0);
  mix.connect(desk, 0, 1);
  desk.connect(out);
  const mono = node("Gain", { channelCount: 1, channelCountMode: "explicit" });
  source.connect(mono);

  // Bass has no direction, the rest of what is added has: it comes from the screen.
  const bass = node("Gain", { gain: 1 });
  const air = node("Gain", { gain: 1 });
  const side = node("StereoPanner", { pan: 0 });
  // Sound from behind you is duller.
  const dull = node("BiquadFilter", { type: "lowpass", frequency: 16_000, Q: -3 });
  bass.connect(mix);
  air.connect(dull).connect(side).connect(mix);

  const deep = node("Gain", { gain: 0 });
  const sub = node("Gain", { gain: 0 });
  const punch = node("Gain", { gain: 0 });
  const body = node("Gain", { gain: 0 });
  const low = steep(mono, "lowpass", 105).connect(machine("af-hit"));
  // The added octave below 50 comes back in as well, so nothing here takes it in a second time.
  steep(low, "highpass", 52).connect(deep).connect(bass);
  steep(steep(steep(steep(steep(low, "highpass", 58), "highpass", 58).connect(machine("af-octave")), "lowpass", 48), "lowpass", 52), "highpass", 24).connect(sub).connect(node("WaveShaper", { curve: Float32Array.from({ length: 2049 }, (_, i) => Math.tanh((i / 1024 - 1) * 2) / 2) })).connect(bass);
  const curve = Float32Array.from({ length: 2049 }, (_, i) => { const x = i / 1024 - 1; return Math.tanh(x * 3) * 0.4 + 0.3 * Math.abs(Math.tanh(x * 4)); });
  const driven = steep(low, "lowpass", 70).connect(node("WaveShaper", { curve, oversample: "2x" }));
  // Steep, because an overtone that is low enough to be made an octave deeper again would go round for ever.
  steep(steep(driven, "highpass", 140), "highpass", 140).connect(node("BiquadFilter", { type: "lowpass", frequency: 290, Q: -3 })).connect(punch).connect(air);
  // The weight of voices, engines and drums.
  steep(steep(source, "highpass", 130), "lowpass", 330).connect(body).connect(air);

  const hall = node("Convolver", { normalize: false });
  const wet = node("Gain", { gain: 1 });
  const echo = node("Gain", { gain: 0 });
  // The walls never stand perfectly still: each ear's echo drifts by a millisecond, far too
  // little to hear as a wrong note. So no single note finds itself again on its way round,
  // and the room can be this big without ever starting to ring.
  const ears = context.createChannelSplitter(2);
  const both = context.createChannelMerger(2);
  source.connect(node("BiquadFilter", { type: "highpass", frequency: 260, Q: -3 })).connect(hall).connect(ears);
  [0.31, 0.43].forEach((speed, ear) => {
    const drift = node("Delay", { delayTime: 0.004 });
    const swing = node("Oscillator", { frequency: speed });
    swing.connect(node("Gain", { gain: 0.0011 })).connect(drift.delayTime);
    swing.start();
    ears.connect(drift, ear).connect(both, 0, ear);
  });
  // The room answers from all around you, and not only from the screen.
  both.connect(echo).connect(wet).connect(mix);
  const sizeTo = (id) => { const sides = clap(context.sampleRate, ECHO[id] || ECHO.vilnia); const buffer = context.createBuffer(2, sides[0].length, context.sampleRate); sides.forEach((data, channel) => buffer.copyToChannel(data, channel)); hall.buffer = buffer; };

  const to = (param, value, time = 0.12) => param.setTargetAtTime(value, context.currentTime, time);
  const dials = { bass: 0.8, power: 0.8 };
  const settle = (time) => {
    to(deep.gain, 0.72 * dials.bass, time);
    to(sub.gain, 11 * dials.bass, time);
    to(punch.gain, 4 * dials.bass, time);
    to(body.gain, 0.3 * dials.power, time);
    to(echo.gain, dials.power, time);
  };
  const dial = (next) => { Object.assign(dials, next); settle(0.1); };

  /*
    Where you are in the hall. "turn" is how far the screen is to your right (1)
    or left (-1), "behind" how much it is at your back, "deep" how far down the
    hall you are, from the screen (0) to the back wall (1).
  */
  const place = ({ turn = 0, behind = 0, deep: down = 0.5 }) => {
    to(side.pan, Math.max(-0.9, Math.min(0.9, turn * 0.9)), 0.08);
    to(dull.frequency, 16_000 - 12_500 * behind, 0.1);
    // Up close the speakers hit you, at the back wall the room answers.
    to(bass.gain, 1.1 - 0.25 * down, 0.15);
    to(wet.gain, 0.65 + 0.35 * down, 0.15);
  };
  settle(0.01);
  const start = () => to(desk.parameters.get("level"), 1, 0.35);
  const stop = () => to(desk.parameters.get("level"), 0, 0.06);
  return { start, stop, sizeTo, place, dial };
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
  const { sizeTo, place, dial } = sound;
  return { sizeTo, place, dial, close };
}

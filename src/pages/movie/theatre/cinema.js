/*
  Cinema sound. The film's sound belongs to another site, so this page cannot
  change it. Chrome can lend a page the sound of its own tab, once you allow it.
  The film itself plays on untouched, and a hall is laid over it: bass an octave
  deeper than the film's own, the overtones that let small speakers suggest it,
  and the echo of the room. All of it moves with you through the hall.

  The borrowed sound also carries what is added here, a moment later. Every path
  therefore stays well below full strength, so it dies away and never builds up.
  Nothing is recorded and nothing leaves the browser.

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
  A note an octave below the one that goes in: the wave is flipped over at every
  second swing, which is how bass pedals have always done it. A filter after it
  keeps only that low note.
*/
const OCTAVE = `registerProcessor("af-octave", class extends AudioWorkletProcessor {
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
});`;

/*
  Everything that is added to the film. The film itself is never touched, and
  that sets the rule here: whatever is added comes back in with the borrowed
  sound a moment later. So the deep notes are made in bands that are not listened
  to: the octave below, and the overtones above that let small speakers hint at
  bass. Those can be loud without ever feeding themselves. Only the plain bass
  and the echo of the room go round, and both stay well below full strength.
*/
export async function effects(context, source) {
  const node = (kind, values = {}) => { const made = context[`create${kind}`](); Object.entries(values).forEach(([name, value]) => { if (made[name] instanceof AudioParam) made[name].value = value; else made[name] = value; }); return made; };
  // Two of the same filter in a row cut twice as steeply.
  const steep = (from, type, frequency) => from.connect(node("BiquadFilter", { type, frequency, Q: 0.71 })).connect(node("BiquadFilter", { type, frequency, Q: 0.71 }));
  const master = node("Gain", { gain: 0 });
  // The browser makes a compressor louder on its own, "even" takes that back.
  const guard = node("DynamicsCompressor", { threshold: -10, knee: 6, ratio: 12, attack: 0.004, release: 0.2 });
  guard.connect(node("Gain", { gain: 0.58 })).connect(master).connect(context.destination);
  const mono = node("Gain", { channelCount: 1, channelCountMode: "explicit" });
  source.connect(mono);

  // Bass has no direction, the rest of what is added has: it comes from the screen.
  const bass = node("Gain", { gain: 1 });
  const air = node("Gain", { gain: 1 });
  const side = node("StereoPanner", { pan: 0 });
  // Sound from behind you is duller.
  const dull = node("BiquadFilter", { type: "lowpass", frequency: 16_000, Q: 0.5 });
  bass.connect(guard);
  air.connect(dull).connect(side).connect(guard);

  steep(mono, "lowpass", 105).connect(node("Gain", { gain: 0.5 })).connect(bass);
  try {
    const code = URL.createObjectURL(new Blob([OCTAVE], { type: "text/javascript" }));
    await context.audioWorklet.addModule(code).finally(() => URL.revokeObjectURL(code));
    const below = new AudioWorkletNode(context, "af-octave", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    steep(steep(mono, "highpass", 58), "lowpass", 104).connect(below);
    steep(steep(below, "lowpass", 50), "highpass", 24).connect(node("Gain", { gain: 1.5 })).connect(bass);
  } catch { /* Without it the hall still has its bass and its echo. */ }
  const curve = Float32Array.from({ length: 2049 }, (_, i) => { const x = i / 1024 - 1; return Math.tanh(x * 5) * 0.5 + 0.32 * Math.abs(Math.tanh(x * 4)); });
  const driven = steep(steep(mono, "lowpass", 92), "highpass", 38).connect(node("Gain", { gain: 2.4 })).connect(node("WaveShaper", { curve, oversample: "2x" }));
  steep(driven, "highpass", 112).connect(node("BiquadFilter", { type: "lowpass", frequency: 290, Q: 0.6 })).connect(node("Gain", { gain: 0.5 })).connect(air);

  const hall = node("Convolver", { normalize: false });
  const wet = node("Gain", { gain: 1 });
  source.connect(node("BiquadFilter", { type: "highpass", frequency: 190, Q: 0.5 })).connect(hall).connect(wet).connect(air);
  const sizeTo = (id) => { const sides = clap(context.sampleRate, ECHO[id] || ECHO.vilnia); const buffer = context.createBuffer(2, sides[0].length, context.sampleRate); sides.forEach((data, channel) => buffer.copyToChannel(data, channel)); hall.buffer = buffer; };
  /*
    Where you are in the hall. "turn" is how far the screen is to your right (1)
    or left (-1), "behind" how much it is at your back, "deep" how far down the
    hall you are, from the screen (0) to the back wall (1).
  */
  const place = ({ turn = 0, behind = 0, deep = 0.5 }) => {
    const now = context.currentTime;
    side.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, turn * 0.9)), now, 0.08);
    dull.frequency.setTargetAtTime(16_000 - 12_500 * behind, now, 0.1);
    // Up close the speakers hit you, at the back wall the room answers.
    bass.gain.setTargetAtTime(1.3 - 0.5 * deep + 0.25 * Math.max(0, deep - 0.8) * 5, now, 0.15);
    wet.gain.setTargetAtTime(0.7 + 0.9 * deep, now, 0.15);
  };
  return { master, sizeTo, place };
}

export async function openCinema(room, { spot, onLight, onEnd }) {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { width: { max: 480 }, height: { max: 300 }, frameRate: 10 },
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false },
    preferCurrentTab: true, selfBrowserSurface: "include", surfaceSwitching: "exclude", systemAudio: "exclude",
  });
  const stop = () => stream.getTracks().forEach((track) => track.stop());
  const [heard] = stream.getAudioTracks();
  if (!heard) { stop(); return null; }
  const stopLight = watch(stream, spot, onLight);
  const context = new AudioContext({ latencyHint: "interactive" });
  const source = context.createMediaStreamSource(new MediaStream([heard]));
  const { master, sizeTo, place } = await effects(context, source);
  sizeTo(room);
  await context.resume();
  master.gain.setTargetAtTime(1, context.currentTime, 0.35);
  let closed = false;
  const close = () => { if (closed) return; closed = true; stopLight(); master.gain.setTargetAtTime(0, context.currentTime, 0.08); window.setTimeout(() => { stop(); context.close(); }, 320); };
  heard.addEventListener("ended", () => { close(); onEnd(); });
  return { sizeTo, place, close };
}

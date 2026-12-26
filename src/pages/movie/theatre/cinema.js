/*
  Cinema sound. The film's sound belongs to another site, so this page cannot
  change it. Chrome can lend a page the sound of its own tab, once you allow it.
  The film itself plays on untouched, and a hall is laid over it: deep bass, the
  harmonics that let small speakers suggest it, and the echo of the room.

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
const WET = 0.075;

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

// Everything that is added to the film. The film itself is never touched.
export function effects(context, source) {
  const node = (kind, values = {}) => { const made = context[`create${kind}`](); Object.entries(values).forEach(([name, value]) => { if (made[name] instanceof AudioParam) made[name].value = value; else made[name] = value; }); return made; };
  const master = node("Gain", { gain: 0 });
  // The browser makes a compressor louder on its own, "even" takes that back.
  const guard = node("DynamicsCompressor", { threshold: -10, knee: 6, ratio: 12, attack: 0.004, release: 0.2 });
  const even = node("Gain", { gain: 0.58 });
  guard.connect(even).connect(master).connect(context.destination);

  const deep = node("BiquadFilter", { type: "lowpass", frequency: 92, Q: 0.6 });
  source.connect(deep).connect(node("Gain", { gain: 0.44 })).connect(guard);
  const curve = Float32Array.from({ length: 1025 }, (_, i) => { const x = i / 512 - 1; return Math.tanh(x * 3.2) * 0.5 + 0.18 * Math.abs(Math.tanh(x * 2.4)); });
  const bite = node("BiquadFilter", { type: "bandpass", frequency: 150, Q: 0.9 });
  deep.connect(node("WaveShaper", { curve, oversample: "2x" })).connect(bite).connect(node("Gain", { gain: 0.14 })).connect(guard);

  const hall = node("Convolver", { normalize: false });
  const thin = node("BiquadFilter", { type: "highpass", frequency: 190, Q: 0.5 });
  source.connect(thin).connect(hall).connect(guard);
  const sizeTo = (id) => { const sides = clap(context.sampleRate, ECHO[id] || ECHO.vilnia); const buffer = context.createBuffer(2, sides[0].length, context.sampleRate); sides.forEach((data, side) => buffer.copyToChannel(data, side)); hall.buffer = buffer; };
  return { master, sizeTo };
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
  const { master, sizeTo } = effects(context, source);
  sizeTo(room);
  await context.resume();
  master.gain.setTargetAtTime(1, context.currentTime, 0.35);
  let closed = false;
  const close = () => { if (closed) return; closed = true; stopLight(); master.gain.setTargetAtTime(0, context.currentTime, 0.08); window.setTimeout(() => { stop(); context.close(); }, 320); };
  heard.addEventListener("ended", () => { close(); onEnd(); });
  return { sizeTo, close };
}

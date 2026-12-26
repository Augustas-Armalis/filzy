import { OPUS } from "@/lib/convert";
import { runFFmpeg } from "@/lib/ffmpeg";
import { categoryOf, extOf, FORMAT_GROUPS, formatByValue, normalizeFormatValue } from "@/lib/formats";
import { decodeImage, encodeImage, sizeOf } from "@/lib/raster";
import { releaseSpooled } from "@/lib/spool";
import { transcodeVideo } from "@/lib/videoEngine";

export const DEFAULT_TARGET_MB = 20; // Discord

const MEDIA_GROUPS = new Set(["image", "video", "audio"]);
const MEDIA_EXTENSIONS = FORMAT_GROUPS
  .filter(({ id }) => MEDIA_GROUPS.has(id))
  .flatMap(({ values }) => values)
  .map((value) => `.${value}`);

export const COMPRESS_ACCEPT = ["image/*", "video/*", "audio/*", ".svg", ...MEDIA_EXTENSIONS].join(",");

const AUDIO_BITRATES = [320, 256, 192, 160, 128, 96, 64, 48, 32];

const DEFAULT_SETTINGS = {
  videoResolution: "auto",
  videoFps: "auto",
  videoBitrate: "auto",
  videoQuality: "balanced",
  keepAudio: true,
  videoAudioBitrate: 128,
  imageFormat: "auto",
  imageDimension: "auto",
  imageQuality: "auto",
  audioFormat: "mp3",
  audioBitrate: "auto",
  audioSampleRate: "original",
  audioChannels: "original",
};

export function defaultCompressionSettings() {
  return { ...DEFAULT_SETTINGS };
}

export function isCompressibleMedia(file) {
  return MEDIA_GROUPS.has(categoryOf(file));
}

function abortError() {
  return new DOMException("Compression cancelled", "AbortError");
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError();
}

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}

export function compressionTargetBytes(file, { mode = "size", mb = DEFAULT_TARGET_MB, percent = 50 } = {}) {
  if (mode === "percent") return Math.max(1, Math.round(file.size * (clamp(Number(percent) || 50, 1, 99) / 100)));
  return Math.max(1, Math.round((Number(mb) || DEFAULT_TARGET_MB) * 1024 * 1024));
}

function probePlayable(file, kind) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const media = document.createElement(kind === "audio" ? "audio" : "video");
    media.preload = "metadata";
    media.muted = true;
    const finish = (metadata) => {
      URL.revokeObjectURL(url);
      media.removeAttribute("src");
      resolve(metadata);
    };
    media.onloadedmetadata = () => finish({
      category: kind,
      duration: Number.isFinite(media.duration) ? media.duration : 0,
      width: media.videoWidth || 0,
      height: media.videoHeight || 0,
    });
    media.onerror = () => finish({ category: kind, duration: 0, width: 0, height: 0 });
    media.src = url;
  });
}

function probeImage(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ category: "image", duration: 0, width: image.naturalWidth || 0, height: image.naturalHeight || 0 });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ category: "image", duration: 0, width: 0, height: 0 });
    };
    image.src = url;
  });
}

export function probeMedia(file) {
  const category = categoryOf(file);
  if (category === "video" || category === "audio") return probePlayable(file, category);
  if (category === "image") return probeImage(file);
  return Promise.resolve({ category: null, duration: 0, width: 0, height: 0 });
}

function chosenHeight(sourceHeight, requested, videoKbps) {
  if (requested && requested !== "auto" && requested !== "original") return Math.min(sourceHeight || Number(requested), Number(requested));
  if (requested === "original") return 0;
  const smart = videoKbps >= 7000 ? 2160 : videoKbps >= 2800 ? 1080 : videoKbps >= 1300 ? 720 : videoKbps >= 650 ? 480 : 360;
  return sourceHeight ? Math.min(sourceHeight, smart) : smart;
}

function chosenFps(requested, videoKbps, sourceFps) {
  if (requested && requested !== "auto" && requested !== "original") return Number(requested);
  if (requested === "original") return 0;
  // Keep the source cadence unless bits are scarce. Halving 60 fps then gives
  // every frame twice the bits, and takes half the time.
  if (videoKbps < 700) return 24;
  return sourceFps > 40 && videoKbps < 5000 ? 30 : 0;
}

export function planVideoCompression(file, meta = {}, opts = {}) {
  const settings = { ...DEFAULT_SETTINGS, ...(opts.settings || {}) };
  const targetBytes = compressionTargetBytes(file, opts);
  const duration = meta.duration || 0;
  // Hardware encoders and container metadata can overshoot a nominal bitrate.
  // Reserve enough overhead to hit the requested size in one pass instead of
  // doing the old second full encode.
  const totalKbps = duration ? (Math.min(targetBytes, file.size) * 8 * 0.88) / 1000 / duration : 1400;
  const audioKbps = settings.keepAudio ? Math.min(Number(settings.videoAudioBitrate) || 128, Math.max(48, totalKbps * 0.22)) : 0;
  const smartBitrate = Math.max(120, Math.round(totalKbps - audioKbps));
  const videoKbps = settings.videoBitrate === "auto" || !Number(settings.videoBitrate)
    ? smartBitrate
    : clamp(Number(settings.videoBitrate), 120, 50_000);
  return {
    targetBytes,
    videoKbps,
    audioKbps: Math.round(audioKbps),
    height: chosenHeight(meta.height || 0, settings.videoResolution, videoKbps),
    fps: chosenFps(settings.videoFps, videoKbps, meta.fps),
    quality: settings.videoQuality,
  };
}

function selectedAudioBitrate(file, meta, opts, settings) {
  if (settings.audioBitrate !== "auto" && Number(settings.audioBitrate)) return clamp(Number(settings.audioBitrate), 24, 512);
  const targetBytes = compressionTargetBytes(file, opts);
  if (!meta.duration) return 128;
  const allowed = (targetBytes * 8 * 0.96) / 1000 / meta.duration;
  return AUDIO_BITRATES.find((bitrate) => bitrate <= allowed) || 32;
}

function outputName(file, extension) {
  const base = file.name.replace(/\.[^.]+$/, "") || "media";
  return `${base}-filzy.${extension}`;
}

function videoPreset(value) {
  if (value === "best") return "veryfast";
  if (value === "fast") return "ultrafast";
  return "superfast";
}

const ATTEMPTS = 4;
const LADDER = [2160, 1440, 1080, 720, 480, 360, 240];

// Encoders aim for a rate, they don't promise one. When a result is (or is
// clearly going to be) too big, go again with fewer bits and a smaller picture:
// past a point, only fewer pixels make the file smaller.
async function fitVideo(plan, { manual, fixedHeight }, encode) {
  let best = null;
  let { videoKbps, height } = plan;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    const last = attempt === ATTEMPTS || videoKbps <= 60;
    const result = await encode({ videoKbps, height, limit: manual || last ? 0 : plan.targetBytes });
    if (result.blob) {
      if (best) releaseSpooled(result.blob.size < best.blob.size ? best.blob : result.blob);
      if (!best || result.blob.size < best.blob.size) best = result;
      if (manual || last || best.blob.size <= plan.targetBytes) break;
    }
    const overshoot = (result.blob?.size || result.projected) / plan.targetBytes;
    videoKbps = Math.max(60, Math.floor((videoKbps / overshoot) * 0.94));
    if (!fixedHeight && overshoot > 1.08) height = LADDER.find((step) => step < (height || result.height || 1081)) || 240;
  }
  return best;
}

async function compressVideo(file, meta, opts) {
  const settings = { ...DEFAULT_SETTINGS, ...opts.settings };
  const name = outputName(file, "mp4");
  const limits = { manual: settings.videoBitrate !== "auto", fixedHeight: settings.videoResolution !== "auto" };
  let plan = planVideoCompression(file, meta, opts);
  try {
    return await fitVideo(plan, limits, ({ videoKbps, height, limit }) => transcodeVideo(file, {
      limit,
      container: "mp4",
      mime: "video/mp4",
      name,
      signal: opts.signal,
      onProgress: opts.onProgress,
      plan: (source) => {
        plan = planVideoCompression(file, { ...meta, fps: source.fps, height: source.height || meta.height }, opts);
        // Sound that is already small enough stays untouched, and older iPhones
        // can only copy it: then the picture makes the room.
        const copyAudio = source.audioCodec === "aac" && (!source.canEncodeAudio || source.audioKbps <= plan.audioKbps * 1.15);
        const extra = copyAudio ? Math.max(0, source.audioKbps - plan.audioKbps) : 0;
        return {
          height: Math.min(height || Infinity, plan.height || Infinity, source.height),
          fps: plan.fps,
          mute: !settings.keepAudio,
          videoBitrate: Math.max(60, videoKbps - extra) * 1000,
          audioBitrate: copyAudio ? null : Math.max(48, plan.audioKbps) * 1000,
        };
      },
    }));
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    opts.onProgress?.(0);
  }

  return fitVideo(plan, limits, async ({ videoKbps, height }) => {
    const filters = [];
    if (height && (!meta.height || meta.height > height)) filters.push(`scale=-2:${height}:flags=${plan.quality === "best" ? "bicubic" : "fast_bilinear"}`);
    if (plan.fps) filters.push(`fps=${plan.fps}`);
    const bytes = await runFFmpeg({
      inputs: [{ blob: file, ext: extOf(file) }],
      ext: "mp4",
      args: ([input], output) => [
        "-i", input,
        "-c:v", "libx264", "-preset", videoPreset(plan.quality),
        "-b:v", `${videoKbps}k`, "-maxrate", `${Math.round(videoKbps * 1.12)}k`, "-bufsize", `${Math.round(videoKbps * 2)}k`,
        "-pix_fmt", "yuv420p",
        ...(filters.length ? ["-vf", filters.join(",")] : []),
        ...(settings.keepAudio ? ["-c:a", "aac", "-b:a", `${plan.audioKbps}k`] : ["-an"]),
        "-movflags", "+faststart",
        output,
      ],
      signal: opts.signal,
      onStatus: opts.onStatus,
      onProgress: opts.onProgress,
      failure: "This video could not be compressed",
    });
    return { blob: new Blob([bytes], { type: "video/mp4" }), name };
  });
}

const AUDIO_CODECS = { mp3: ["libmp3lame"], aac: ["aac"], opus: OPUS };

async function compressAudio(file, meta, opts) {
  const settings = { ...DEFAULT_SETTINGS, ...opts.settings };
  const format = settings.audioFormat in AUDIO_CODECS ? settings.audioFormat : "mp3";
  const bytes = await runFFmpeg({
    inputs: [{ blob: file, ext: extOf(file) }],
    ext: format,
    args: ([input], output) => [
      "-i", input,
      "-vn",
      "-c:a", ...AUDIO_CODECS[format],
      "-b:a", `${selectedAudioBitrate(file, meta, opts, settings)}k`,
      ...(settings.audioSampleRate === "original" || format === "opus" ? [] : ["-ar", String(settings.audioSampleRate)]),
      ...(settings.audioChannels === "original" ? [] : ["-ac", settings.audioChannels === "mono" ? "1" : "2"]),
      output,
    ],
    signal: opts.signal,
    onStatus: opts.onStatus,
    onProgress: opts.onProgress,
    failure: "This audio could not be compressed",
  });
  return { blob: new Blob([bytes], { type: formatByValue(format).mime }), name: outputName(file, format) };
}

// Animated GIFs stay animated: fewer pixels and frames until they fit.
async function compressGif(file, meta, opts, targetBytes) {
  let scale = clamp(Math.sqrt(targetBytes / file.size), 0.15, 1);
  let best = null;
  for (let pass = 0; pass < 3; pass += 1) {
    const width = Math.max(80, Math.round((meta.width || 480) * scale));
    const bytes = await runFFmpeg({
      inputs: [{ blob: file, ext: "gif" }],
      ext: "gif",
      args: ([input], output) => ["-i", input, "-vf", `fps=${pass ? 10 : 15},scale=${width}:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=single:max_colors=${pass ? 96 : 160}[p];[b][p]paletteuse=new=1:dither=bayer:bayer_scale=5`, output],
      signal: opts.signal,
      onStatus: opts.onStatus,
      onProgress: opts.onProgress,
      failure: "This GIF could not be compressed",
    });
    const blob = new Blob([bytes], { type: "image/gif" });
    if (!best || blob.size < best.size) best = blob;
    if (best.size <= targetBytes) break;
    scale *= clamp(Math.sqrt(targetBytes / blob.size) * 0.92, 0.4, 0.9);
  }
  return { blob: best, name: outputName(file, "gif") };
}

const IMAGE_FORMATS = ["png", "jpg", "webp", "avif"];

function imageOutputFormat(source, requested) {
  if (IMAGE_FORMATS.includes(requested)) return requested;
  if (IMAGE_FORMATS.includes(source) && (requested === "same" || source !== "png")) return source;
  return "webp";
}

async function compressImage(file, meta, opts) {
  const settings = { ...DEFAULT_SETTINGS, ...opts.settings };
  const targetBytes = compressionTargetBytes(file, opts);
  const sourceFormat = normalizeFormatValue(extOf(file));
  if (sourceFormat === "gif" && ["auto", "same"].includes(settings.imageFormat)) return compressGif(file, meta, opts, targetBytes);

  // Decoded once; every attempt below only encodes.
  const source = await decodeImage(file);
  const original = sizeOf(source);
  let format = imageOutputFormat(sourceFormat, settings.imageFormat);
  const encode = async (quality, scale) => {
    throwIfAborted(opts.signal);
    const options = { width: original.width * scale, height: original.height * scale, quality };
    const blob = await encodeImage(source, { ...options, format });
    if (blob) return blob;
    format = "jpg"; // Safari can't write WebP or AVIF
    return encodeImage(source, { ...options, format });
  };

  const edge = Math.max(original.width, original.height);
  let scale = Number(settings.imageDimension) ? Math.min(1, Number(settings.imageDimension) / edge) : 1;
  const manual = settings.imageQuality !== "auto";
  let best = null;
  try {
    for (let pass = 0; pass < 6; pass += 1) {
      const top = manual ? clamp(Number(settings.imageQuality) / 100, 0.2, 1) : 0.92;
      let blob = await encode(top, scale);
      if (blob.size > targetBytes && !manual && format !== "png") {
        // Four halvings land within a few percent of the best quality that fits.
        let low = 0.4;
        let high = top;
        let fitting = null;
        for (let step = 0; step < 4; step += 1) {
          const quality = (low + high) / 2;
          const candidate = await encode(quality, scale);
          if (candidate.size <= targetBytes) { fitting = candidate; low = quality; } else high = quality;
          if (candidate.size < blob.size) blob = candidate;
        }
        blob = fitting || blob;
      }
      if (!best || blob.size < best.size) best = blob;
      opts.onProgress?.((pass + 1) / 7);
      if (best.size <= targetBytes || edge * scale <= 320) break;
      scale *= clamp(Math.sqrt(targetBytes / best.size) * 0.95, 0.4, 0.92);
    }
  } finally {
    source.close?.();
  }
  return { blob: best, name: outputName(file, format) };
}

/** Make a file fit a size. Resolves to { blob, name, targetBytes, unchanged, over }. */
export async function compressMedia(file, opts = {}) {
  const category = categoryOf(file);
  if (!MEDIA_GROUPS.has(category)) throw new Error("Choose an image, video or audio file.");
  throwIfAborted(opts.signal);
  const targetBytes = compressionTargetBytes(file, opts);
  if (file.size <= targetBytes && !opts.force) return { blob: file, name: file.name, targetBytes, unchanged: true };
  const meta = opts.meta || await probeMedia(file);
  const work = category === "video" ? compressVideo : category === "audio" ? compressAudio : compressImage;
  const result = await work(file, meta, opts);
  if (result.blob.size >= file.size) return { blob: file, name: file.name, targetBytes, unchanged: true, over: file.size > targetBytes };
  return { ...result, targetBytes, over: result.blob.size > targetBytes };
}

import { formatByValue, detectFormat, extOf, sourceValueOf, normalizeFormatValue, categoryOf, CANVAS_OUTPUTS } from "@/lib/formats";
import { runFFmpeg } from "@/lib/ffmpeg";
import { decodeImage, encodeImage, sizeOf } from "@/lib/raster";
import { canRemux, transcodeVideo } from "@/lib/videoEngine";
import { traceImageToSvg } from "@/lib/svgTrace";
import { convertTextFile, isTextConversion } from "@/lib/textConvert";
import { imageToPdf } from "@/lib/pdfConvert";

/*
  The conversion engine. Two routes:

  1) CANVAS / VECTOR TRACE — common raster images are decoded by the browser
     and re-encoded to png/jpg/webp/avif, while SVG output is composed from
     actual traced paths and color layers.

  2) FFMPEG (lazy self-hosted WASM) — everything else: all audio, all video,
     exotic image formats, video→gif, and video→audio.

  Every path resolves to { blob, name } so the UI can preview + download.
*/

function outName(file, targetValue) {
  const base = file.name.replace(/\.[^.]+$/, "") || "file";
  const ext = targetValue === "jpg" ? "jpg" : targetValue;
  return `${base}.${ext}`;
}

function abortError() {
  return new DOMException("Conversion cancelled", "AbortError");
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError();
}

function qualityValue(value) {
  if (typeof value === "number") return Math.max(0.1, Math.min(1, value));
  if (value === "small") return 0.7;
  if (value === "best") return 0.96;
  return 0.88;
}

function outputSize(sourceWidth, sourceHeight, width, height, lockAspect = true) {
  const wantedWidth = Number(width) > 0 ? Number(width) : null;
  const wantedHeight = Number(height) > 0 ? Number(height) : null;
  if (!wantedWidth && !wantedHeight) return { width: sourceWidth, height: sourceHeight };
  if (!lockAspect && wantedWidth && wantedHeight) return { width: wantedWidth, height: wantedHeight };
  if (wantedWidth && wantedHeight) {
    const scale = Math.min(wantedWidth / sourceWidth, wantedHeight / sourceHeight);
    return { width: Math.max(1, Math.round(sourceWidth * scale)), height: Math.max(1, Math.round(sourceHeight * scale)) };
  }
  if (wantedWidth) return { width: wantedWidth, height: Math.max(1, Math.round(sourceHeight * (wantedWidth / sourceWidth))) };
  return { width: Math.max(1, Math.round(sourceWidth * (wantedHeight / sourceHeight))), height: wantedHeight };
}

async function canvasConvert(file, targetValue, { quality = "balanced", width, height, lockAspect = true, signal } = {}) {
  const source = await decodeImage(file);
  throwIfAborted(signal);
  const original = sizeOf(source);
  const size = outputSize(original.width, original.height, width, height, lockAspect);
  const blob = await encodeImage(source, { ...size, format: targetValue, quality: qualityValue(quality) });
  source.close?.();
  throwIfAborted(signal);
  if (!blob) throw new Error("This browser needs the studio engine for that format");
  return { blob, name: outName(file, targetValue) };
}

// libopus crashes in the WebAssembly build; ffmpeg's own encoder doesn't.
// Opus always runs at 48 kHz.
export const OPUS = ["opus", "-strict", "-2", "-ar", "48000"];

// Build ffmpeg args for a given target. Sensible high-quality defaults.
function crfFor(quality) {
  if (quality === "small") return "30";
  if (quality === "best") return "18";
  return "23";
}

function audioArgs(settings) {
  const args = [];
  if (settings.bitrate) args.push("-b:a", `${settings.bitrate}k`);
  if (settings.sampleRate && settings.sampleRate !== "auto") args.push("-ar", String(settings.sampleRate));
  if (settings.mono) args.push("-ac", "1");
  return args;
}

function videoFilters(settings) {
  const filters = [];
  if (settings.resolution && settings.resolution !== "original") filters.push(`scale=-2:${settings.resolution}`);
  else if (settings.width || settings.height) {
    const width = settings.width || -2;
    const height = settings.height || -2;
    filters.push(`scale=${width}:${height}`);
  }
  if (settings.fps && settings.fps !== "original") filters.push(`fps=${settings.fps}`);
  return filters;
}

function ffmpegArgs(inName, outNm, targetValue, settings = {}) {
  const a = ["-i", inName];
  const filters = videoFilters(settings);
  const vf = filters.length ? ["-vf", filters.join(",")] : [];
  const noAudio = settings.mute ? ["-an"] : [];
  const crf = crfFor(settings.quality);
  switch (targetValue) {
    case "mp4":
      return [...a, ...vf, "-c:v", "libx264", "-preset", settings.quality === "best" ? "veryfast" : "superfast", "-crf", crf, "-pix_fmt", "yuv420p", ...noAudio, ...(settings.mute ? [] : ["-c:a", "aac", "-b:a", "192k"]), "-movflags", "+faststart", outNm];
    case "webm":
      return [...a, ...vf, "-c:v", "libvpx-vp9", "-crf", settings.quality === "best" ? "24" : settings.quality === "small" ? "38" : "31", "-b:v", "0", "-deadline", "realtime", "-cpu-used", "8", ...noAudio, ...(settings.mute ? [] : ["-c:a", ...OPUS]), outNm];
    case "mkv":
    case "mov":
    case "m4v":
      return [...a, ...vf, "-c:v", "libx264", "-preset", settings.quality === "best" ? "veryfast" : "superfast", "-crf", crf, "-pix_fmt", "yuv420p", ...noAudio, ...(settings.mute ? [] : ["-c:a", "aac", "-b:a", "192k"]), outNm];
    case "avi":
      return [...a, ...vf, "-c:v", "mpeg4", "-q:v", settings.quality === "best" ? "2" : settings.quality === "small" ? "7" : "4", ...noAudio, ...(settings.mute ? [] : ["-c:a", "libmp3lame", "-b:a", "192k"]), outNm];
    case "3gp":
    case "3g2":
      return [...a, ...vf, "-c:v", "libx264", "-preset", settings.quality === "best" ? "veryfast" : "superfast", "-crf", crf, "-pix_fmt", "yuv420p", ...noAudio, ...(settings.mute ? [] : ["-c:a", "aac", "-b:a", "128k"]), "-movflags", "+faststart", outNm];
    case "flv":
      return [...a, ...vf, "-c:v", "flv", "-q:v", settings.quality === "best" ? "3" : settings.quality === "small" ? "9" : "6", ...noAudio, ...(settings.mute ? [] : ["-c:a", "libmp3lame", "-b:a", "128k"]), outNm];
    case "mpeg":
    case "mpg":
      return [...a, ...vf, "-c:v", "mpeg2video", "-q:v", settings.quality === "best" ? "2" : settings.quality === "small" ? "7" : "4", ...noAudio, ...(settings.mute ? [] : ["-c:a", "mp2", "-b:a", "192k"]), outNm];
    case "ogv":
      return [...a, ...vf, "-c:v", "libtheora", "-q:v", settings.quality === "best" ? "9" : settings.quality === "small" ? "4" : "7", ...noAudio, ...(settings.mute ? [] : ["-c:a", "libvorbis", "-q:a", "5"]), outNm];
    case "ts":
      return [...a, ...vf, "-c:v", "libx264", "-preset", settings.quality === "best" ? "veryfast" : "superfast", "-crf", crf, "-pix_fmt", "yuv420p", ...noAudio, ...(settings.mute ? [] : ["-c:a", "aac", "-b:a", "192k"]), "-f", "mpegts", outNm];
    case "m2ts":
      return [...a, ...vf, "-c:v", "libx264", "-preset", settings.quality === "best" ? "veryfast" : "superfast", "-crf", crf, "-pix_fmt", "yuv420p", ...noAudio, ...(settings.mute ? [] : ["-c:a", "aac", "-b:a", "192k"]), "-mpegts_m2ts_mode", "1", "-f", "mpegts", outNm];
    case "vob":
      return [...a, ...vf, "-c:v", "mpeg2video", "-q:v", settings.quality === "best" ? "2" : settings.quality === "small" ? "7" : "4", ...noAudio, ...(settings.mute ? [] : ["-c:a", "ac3", "-b:a", "192k"]), "-f", "vob", outNm];
    case "wmv":
      return [...a, ...vf, "-c:v", "wmv2", "-q:v", settings.quality === "best" ? "2" : settings.quality === "small" ? "7" : "4", ...noAudio, ...(settings.mute ? [] : ["-c:a", "wmav2", "-b:a", "192k"]), outNm];
    case "gif":
      if (settings.still) return [...a, "-vf", `scale='min(${settings.width || 480},iw)':-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse`, "-frames:v", "1", outNm];
      return [...a, "-vf", `fps=${settings.fps || 12},scale='min(${settings.width || 480},iw)':-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=single[p];[b][p]paletteuse=new=1:dither=bayer:bayer_scale=4`, "-loop", settings.loop === false ? "-1" : "0", outNm];
    case "mp3":
      return [...a, "-vn", "-c:a", "libmp3lame", ...audioArgs(settings), outNm];
    case "wav":
      return [...a, "-vn", "-c:a", "pcm_s16le", ...(settings.sampleRate && settings.sampleRate !== "auto" ? ["-ar", String(settings.sampleRate)] : []), ...(settings.mono ? ["-ac", "1"] : []), outNm];
    case "m4a":
    case "m4b":
    case "aac":
      return [...a, "-vn", "-c:a", "aac", ...audioArgs(settings), outNm];
    case "ogg":
    case "oga":
      return [...a, "-vn", "-c:a", "libvorbis", ...audioArgs(settings), outNm];
    case "opus":
      return [...a, "-vn", "-c:a", ...OPUS, ...audioArgs({ ...settings, sampleRate: "auto" }), outNm];
    case "weba":
      return [...a, "-vn", "-c:a", ...OPUS, ...audioArgs({ ...settings, sampleRate: "auto" }), "-f", "webm", outNm];
    case "flac":
      return [...a, "-vn", "-c:a", "flac", ...(settings.sampleRate && settings.sampleRate !== "auto" ? ["-ar", String(settings.sampleRate)] : []), ...(settings.mono ? ["-ac", "1"] : []), outNm];
    case "ac3":
      return [...a, "-vn", "-c:a", "ac3", ...audioArgs(settings), outNm];
    case "aiff":
    case "aif":
    case "aifc":
      return [...a, "-vn", "-c:a", "pcm_s16be", ...(settings.sampleRate && settings.sampleRate !== "auto" ? ["-ar", String(settings.sampleRate)] : []), ...(settings.mono ? ["-ac", "1"] : []), "-f", "aiff", outNm];
    case "au":
      return [...a, "-vn", "-c:a", "pcm_s16be", ...(settings.sampleRate && settings.sampleRate !== "auto" ? ["-ar", String(settings.sampleRate)] : []), ...(settings.mono ? ["-ac", "1"] : []), outNm];
    case "caf":
      return [...a, "-vn", "-c:a", "pcm_s16le", ...(settings.sampleRate && settings.sampleRate !== "auto" ? ["-ar", String(settings.sampleRate)] : []), ...(settings.mono ? ["-ac", "1"] : []), outNm];
    case "wma":
      return [...a, "-vn", "-c:a", "wmav2", ...audioArgs(settings), outNm];
    // still images: one frame
    case "webp":
      return [...a, ...vf, "-frames:v", "1", "-c:v", "libwebp", "-quality", String(Math.round(qualityValue(settings.quality) * 100)), outNm];
    case "jpg":
      return [...a, ...vf, "-frames:v", "1", "-q:v", settings.quality === "best" ? "2" : settings.quality === "small" ? "8" : "4", outNm];
    case "ico":
      return [...a, "-vf", "scale=256:256:force_original_aspect_ratio=decrease", "-frames:v", "1", outNm];
    default:
      return [...a, ...vf, "-frames:v", "1", outNm];
  }
}

async function ffmpegConvert(file, targetValue, { onStatus, onProgress, signal, ...settings } = {}) {
  const label = targetValue.toUpperCase();
  const data = await runFFmpeg({
    inputs: [{ blob: file, ext: extOf(file) }],
    args: ([input], output) => ffmpegArgs(input, output, targetValue, settings),
    ext: targetValue,
    signal,
    onStatus,
    onProgress,
    failure: `Could not create ${label}`,
  });
  return { blob: new Blob([data], { type: formatByValue(targetValue)?.mime || "application/octet-stream" }), name: outName(file, targetValue) };
}

const SMALL_BITS_PER_PIXEL = 0.05;

async function nativeVideoConvert(file, targetValue, { onProgress, signal, quality, resolution, fps, mute }) {
  const height = Number(resolution) || null;
  const name = outName(file, targetValue);
  return transcodeVideo(file, {
    container: targetValue,
    mime: formatByValue(targetValue).mime,
    name,
    signal,
    onProgress,
    // "Smaller" is the only quality that asks for a new encode by itself.
    plan: (source) => {
      const lines = Math.min(height || source.height, source.height);
      const rate = Math.min(Number(fps) || source.fps || 30, 60);
      return {
        height,
        fps: Number(fps) || null,
        mute,
        ...(quality === "small" ? { videoBitrate: Math.round(lines * lines * (16 / 9) * rate * SMALL_BITS_PER_PIXEL) } : {}),
      };
    },
  });
}

// ffmpeg can't read these, the browser can: hand it a PNG instead.
const BROWSER_ONLY_IMAGES = new Set(["svg", "avif", "heic", "heif"]);

// Decide the route and convert. Returns { blob, name }.
export async function convertFile(file, targetValue, opts = {}) {
  throwIfAborted(opts.signal);
  const source = detectFormat(file);
  const sourceExt = source?.value || extOf(file);

  if (isTextConversion(file, targetValue)) return convertTextFile(file, targetValue, opts);

  if (targetValue === "pdf" && categoryOf(file) === "image") {
    try {
      return await imageToPdf(file, opts);
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      opts.onStatus?.("Preparing image for PDF…");
      const raster = await ffmpegConvert(file, "png", opts);
      const proxy = new File([raster.blob], `${file.name.replace(/\.[^.]+$/, "")}.png`, { type: "image/png" });
      return imageToPdf(proxy, opts);
    }
  }

  if (normalizeFormatValue(sourceValueOf(file)) === normalizeFormatValue(targetValue) && !["image", "audio", "video"].includes(source?.category)) {
    opts.onProgress?.(1);
    return { blob: file, name: file.name };
  }

  // Unknown catalog formats are still valid for same-format conversion: it is
  // an intentional client-side pass-through, not a disabled or fake action.
  if (normalizeFormatValue(sourceValueOf(file)) === normalizeFormatValue(targetValue) && !formatByValue(targetValue)) {
    opts.onProgress?.(1);
    return { blob: file, name: file.name };
  }

  if (!formatByValue(targetValue)) throw new Error("This output format is coming soon");

  if (targetValue === "svg") {
    try {
      return await traceImageToSvg(file, opts);
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      // RAW/HEIC/TIFF variants are not consistently browser-decodable. Decode
      // them locally through ffmpeg first, then feed the raster into the same
      // vector tracer so the final output is still composed of SVG paths.
      opts.onStatus?.("Preparing image for tracing…");
      const raster = await ffmpegConvert(file, "png", opts);
      const proxy = new File([raster.blob], `${file.name.replace(/\.[^.]+$/, "")}.png`, { type: "image/png" });
      return traceImageToSvg(proxy, opts);
    }
  }

  // Images the browser can read and write itself. It says no by failing.
  let input = file;
  if (categoryOf(file) === "image" && sourceExt !== "gif" || CANVAS_OUTPUTS.has(targetValue) && sourceExt === "gif") {
    if (CANVAS_OUTPUTS.has(targetValue)) {
      try {
        return await canvasConvert(file, targetValue, opts);
      } catch (error) {
        if (error?.name === "AbortError") throw error;
      }
    }
    if (BROWSER_ONLY_IMAGES.has(sourceExt)) {
      const raster = await canvasConvert(file, "png", { signal: opts.signal }).catch((error) => {
        if (error?.name === "AbortError") throw error;
        throw new Error(["heic", "heif"].includes(sourceExt) ? "This browser can't open HEIC photos. It works in Safari." : "This image can't be opened here.");
      });
      input = new File([raster.blob], raster.name, { type: "image/png" });
    }
  }

  // The device's own video encoder, or a plain copy where nothing changes.
  if (categoryOf(file) === "video" && canRemux(targetValue)) {
    try {
      return await nativeVideoConvert(file, targetValue, opts);
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      opts.onProgress?.(0);
    }
  }

  // Everything else goes through ffmpeg.
  return ffmpegConvert(input, targetValue, { ...opts, still: categoryOf(input) === "image" && extOf(input) !== "gif" });
}

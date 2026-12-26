import { OPUS } from "@/lib/convert";
import { audioChoices, EXTRACT_PROXY, findFormat } from "@/lib/extract";
import { runFFmpeg } from "@/lib/ffmpeg";
import { createSpool, releaseSpooled } from "@/lib/spool";

/* Downloads the original streams and turns them into the chosen file, all in
   the browser. Video is never re-encoded, and audio only when the format asks
   for it (MP3, FLAC, WAV). */

const PART_BYTES = 4 * 1024 * 1024;
const BROWSER_PART_BYTES = 1024 * 1024;
const PARALLEL_PARTS = 4;
const PART_ATTEMPTS = 4;
const STALL_AFTER = 20_000;

const MIME = {
  mp4: "video/mp4",
  webm: "video/webm",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  opus: "audio/ogg",
  flac: "audio/flac",
  wav: "audio/wav",
};

function abortError() {
  return new DOMException("Extraction cancelled", "AbortError");
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError();
}

/* ── Names and tags ───────────────────────────────────────────────────────── */

// "(Official Video)", "[Lyrics]" and friends say something about the upload,
// not about the song. Remixes, live takes and featured artists stay.
const NOISE = /\s*[([{][^)\]}]*\b(official|lyrics?|visuali[sz]er|audio|video|4k|8k|hd|hq|m\/?v)\b[^)\]}]*[)\]}]/gi;

export function trackInfo(media) {
  const author = String(media?.author || "").replace(/\s+-\s+Topic$/i, "").replace(/VEVO$/, "").trim();
  const full = String(media?.title || "Untitled").replace(NOISE, "").replace(/\s{2,}/g, " ").trim() || String(media?.title);
  const split = full.match(/^(.{1,80}?)\s+[-–—]\s+(.+)$/);
  const artist = split ? split[1].trim() : author;
  const title = split ? split[2].trim() : full;
  return { artist, title, name: artist && media?.provider?.id === "youtube" ? `${artist} - ${title}` : title };
}

export function safeBaseName(value) {
  return String(value || "media")
    .normalize("NFKC")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 120)
    .trim() || "media";
}

/* Square cover art, the way music players show it. Best effort: a file without
   a cover is still the file people came for. */
async function coverArt(media, signal) {
  const videoId = media?.provider?.videoId;
  const candidates = videoId
    ? [`https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`, `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`]
    : [];
  for (const url of candidates) {
    try {
      const endpoint = new URL(EXTRACT_PROXY, window.location.origin);
      endpoint.searchParams.set("url", url);
      const response = await fetch(endpoint, { signal: AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(8000)].filter(Boolean)) : signal });
      if (!response.ok) continue;
      const bitmap = await createImageBitmap(await response.blob());
      // hqdefault is 4:3 with black bars above and below the 16:9 picture.
      const side = Math.min(bitmap.width, Math.round(bitmap.width / bitmap.height < 1.5 ? bitmap.height * 0.75 : bitmap.height));
      const size = Math.min(side, 800);
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      canvas.getContext("2d").drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
      bitmap.close();
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
      if (blob) return blob;
    } catch {
      throwIfAborted(signal);
    }
  }
  return null;
}

/* ── Downloading ──────────────────────────────────────────────────────────── */

export class SourceExpiredError extends Error {}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    const stop = () => { clearTimeout(timer); reject(abortError()); };
    const timer = setTimeout(() => { signal?.removeEventListener("abort", stop); resolve(); }, ms);
    if (signal?.aborted) stop();
    else signal?.addEventListener("abort", stop, { once: true });
  });
}

/* Fetches [start, end] and hands every piece to onData(bytes, position). Picks
   up after the last byte that arrived when a request breaks off. */
async function fetchPart(endpointFor, start, end, { signal, onData, onHead }) {
  let offset = start;
  for (let attempt = 1; ; attempt += 1) {
    const request = new AbortController();
    const cancel = () => request.abort();
    signal?.addEventListener("abort", cancel, { once: true });
    let stall = setTimeout(cancel, STALL_AFTER);
    const before = offset;
    try {
      throwIfAborted(signal);
      const response = await fetch(endpointFor(offset, end), {
        signal: request.signal,
        headers: { range: `bytes=${offset}-${end}` },
      });
      if ([403, 404, 410].includes(response.status)) {
        throw new SourceExpiredError("The source link expired. Try again.");
      }
      if (!response.ok || !response.body) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || `The source returned ${response.status}.`);
      }
      // A server that ignores Range answers with everything from byte 0.
      const whole = response.status === 200;
      if (whole && offset > 0) throw new Error("The source does not support resuming.");
      const total = Number((response.headers.get("content-range") || "").match(/\/(\d+)$/)?.[1])
        || (whole ? Number(response.headers.get("content-length")) : 0) || 0;
      onHead?.({ total, whole });
      const reader = response.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        clearTimeout(stall);
        stall = setTimeout(cancel, STALL_AFTER);
        if (!value?.byteLength) continue;
        await onData(value, offset);
        offset += value.byteLength;
      }
      if (whole || offset > end || (total && offset >= total)) return offset;
      if (!Number.isFinite(end) || (!total && offset > before)) return offset;
      throw new Error("The source closed the connection early.");
    } catch (error) {
      throwIfAborted(signal);
      if (error instanceof SourceExpiredError) throw error;
      if (offset > before) attempt = 0; // moving again, however slowly
      if (attempt >= PART_ATTEMPTS) throw new Error("The download kept getting interrupted. Try again.", { cause: error });
      await wait(400 * 2 ** attempt, signal);
    } finally {
      clearTimeout(stall);
      signal?.removeEventListener("abort", cancel);
    }
  }
}

async function downloadParts(endpointFor, { signal, onProgress, expectedBytes = 0, mimeType, name, partBytes = PART_BYTES }) {
  const spool = await createSpool(mimeType);
  // One failed part ends the rest right away.
  const group = new AbortController();
  const cancel = () => group.abort();
  signal?.addEventListener("abort", cancel, { once: true });
  let total = 0;
  let whole = false;
  let received = 0;
  const onData = async (bytes, position) => {
    await spool.write(bytes, position);
    received += bytes.byteLength;
    const size = total || expectedBytes;
    if (size) onProgress?.(Math.min(0.995, received / size));
  };
  try {
    throwIfAborted(signal);
    // The first part tells the real size; the others follow side by side.
    let next = await fetchPart(endpointFor, 0, partBytes - 1, {
      signal: group.signal,
      onData,
      onHead: (head) => { total ||= head.total; whole ||= head.whole; },
    });
    if (!whole && total) {
      const lane = async () => {
        while (next < total) {
          const start = next;
          const end = Math.min(total, start + partBytes) - 1;
          next = end + 1;
          await fetchPart(endpointFor, start, end, { signal: group.signal, onData });
        }
      };
      await Promise.all(Array.from({ length: PARALLEL_PARTS }, lane));
    } else if (!whole && next >= partBytes) {
      // Size unknown: keep asking until a part comes back short.
      for (let at = next; ; at = next) {
        next = await fetchPart(endpointFor, at, at + partBytes - 1, { signal: group.signal, onData });
        if (next < at + partBytes) break;
      }
    }
    if (!received) throw new Error("The source sent an empty file.");
    onProgress?.(1);
    return await spool.finish(name);
  } catch (error) {
    group.abort();
    await spool.abort();
    throwIfAborted(signal);
    throw error;
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
}

function downloadFormat(format, { signal, onProgress } = {}) {
  const target = format?.raw?.url;
  if (!target) throw new SourceExpiredError("That source format is no longer available.");
  const { workerSessionId: sessionId, workerProxy = EXTRACT_PROXY, sourceUrl } = format.raw;
  const base = new URL(workerProxy, window.location.origin);
  if (sessionId) {
    base.pathname = `${base.pathname.replace(/\/$/, "")}/browser-media`;
    base.search = "";
    base.searchParams.set("sessionId", sessionId);
  }
  base.searchParams.set("url", target);
  if (sourceUrl && !sessionId) base.searchParams.set("source", sourceUrl);
  return downloadParts(() => base, {
    signal,
    onProgress,
    expectedBytes: format.bytes,
    mimeType: format.mimeType,
    name: `source.${format.container || "bin"}`,
    partBytes: sessionId ? BROWSER_PART_BYTES : PART_BYTES,
  });
}

/* ── Video: put the original streams into one file ────────────────────────── */

async function muxWithBrowser(videoBlob, audioBlob, target, { signal, onProgress } = {}) {
  const media = await import("mediabunny");
  const videoInput = new media.Input({ source: new media.BlobSource(videoBlob), formats: media.ALL_FORMATS });
  const audioInput = new media.Input({ source: new media.BlobSource(audioBlob), formats: media.ALL_FORMATS });
  const spool = await createSpool(MIME[target]);
  const writable = new WritableStream({ write: (chunk) => spool.write(chunk.data, chunk.position) });
  const output = new media.Output({
    format: target === "webm" ? new media.WebMOutputFormat() : new media.Mp4OutputFormat({ fastStart: false }),
    target: new media.StreamTarget(writable, { chunked: true, chunkSize: 8 * 1024 * 1024 }),
  });
  const conversions = [];
  const cancel = () => conversions.forEach((conversion) => void conversion.cancel());
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    const shared = { output, tracks: "primary", composable: true, showWarnings: false };
    conversions.push(
      await media.Conversion.init({ ...shared, input: videoInput, video: {}, audio: { discard: true } }),
      await media.Conversion.init({ ...shared, input: audioInput, video: { discard: true }, audio: {} }),
    );
    if (conversions.some((conversion) => !conversion.utilizedTracks.length)) throw new Error("Unsupported source codecs");
    const progress = [0, 0];
    conversions.forEach((conversion, index) => {
      conversion.onProgress = (value) => { progress[index] = value; onProgress?.((progress[0] + progress[1]) / 2); };
    });
    await output.start();
    await Promise.all(conversions.map((conversion) => conversion.execute()));
    throwIfAborted(signal);
    await output.finalize();
    return await spool.finish(`combined.${target}`);
  } catch (error) {
    await spool.abort();
    throwIfAborted(signal);
    throw error;
  } finally {
    signal?.removeEventListener("abort", cancel);
    videoInput.dispose();
    audioInput.dispose();
  }
}

async function muxStreams(videoBlob, audioBlob, video, audio, target, options) {
  try {
    return await muxWithBrowser(videoBlob, audioBlob, target, options);
  } catch (error) {
    if (error?.name === "AbortError") throw error;
  }
  const bytes = await runFFmpeg({
    ...options,
    inputs: [{ blob: videoBlob, ext: video.container || "mp4" }, { blob: audioBlob, ext: audio.container || "webm" }],
    ext: target,
    failure: "Could not combine sound and picture",
    args: ([videoPath, audioPath], output) => [
      "-i", videoPath, "-i", audioPath, "-map", "0:v:0", "-map", "1:a:0", "-c", "copy",
      ...(target === "mp4" ? ["-movflags", "+faststart"] : []), output,
    ],
  });
  return new Blob([bytes], { type: MIME[target] });
}

async function extractVideo(media, settings, { signal, onProgress, onPhase }) {
  const video = findFormat(media, settings.formatId);
  if (!video?.hasVideo) throw new Error("Choose one of the available video qualities.");
  onPhase?.("Downloading");
  if (video.hasAudio || !settings.includeAudio) return downloadFormat(video, { signal, onProgress });

  const audio = findFormat(media, settings.audioId) || findFormat(media, audioChoices(media, settings.target)[0]?.value);
  if (!audio) throw new Error("This quality has no matching sound. Try another one.");
  const total = Math.max(1, video.bytes + audio.bytes);
  const done = { video: 0, audio: 0 };
  const track = (key, format) => (value) => {
    done[key] = value * format.bytes;
    onProgress?.(((done.video + done.audio) / total) * 0.95);
  };
  const [videoBlob, audioBlob] = await Promise.all([
    downloadFormat(video, { signal, onProgress: track("video", video) }),
    downloadFormat(audio, { signal, onProgress: track("audio", audio) }),
  ]);
  onPhase?.("Finishing");
  try {
    return await muxStreams(videoBlob, audioBlob, video, audio, settings.target, {
      signal,
      onProgress: (value) => onProgress?.(0.95 + value * 0.05),
    });
  } finally {
    releaseSpooled(videoBlob);
    releaseSpooled(audioBlob);
  }
}

/* ── Audio ────────────────────────────────────────────────────────────────── */

const TAGGED = ["mp3", "m4a", "flac"]; // containers that carry a cover

export function audioArguments({ target, bitrate = "320", sourceCodec = "", tags = {}, hasCover = false }) {
  return ([source, cover], output) => {
    const withCover = hasCover && cover && TAGGED.includes(target);
    const codec = {
      mp3: ["-c:a", "libmp3lame", "-b:a", `${bitrate}k`, "-id3v2_version", "3"],
      m4a: sourceCodec === "AAC" ? ["-c:a", "copy", "-movflags", "+faststart"] : ["-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart"],
      opus: sourceCodec === "Opus" ? ["-c:a", "copy"] : ["-c:a", ...OPUS, "-b:a", "192k"],
      flac: ["-c:a", "flac", "-sample_fmt", "s16"],
      wav: ["-c:a", "pcm_s16le"],
    }[target];
    return [
      "-i", source,
      ...(withCover ? ["-i", cover] : []),
      "-map", "0:a:0",
      ...(withCover ? ["-map", "1:v:0", "-c:v", "copy", "-disposition:v:0", "attached_pic"] : ["-vn"]),
      ...codec,
      "-map_metadata", "-1",
      ...Object.entries(tags).flatMap(([key, value]) => (value ? ["-metadata", `${key}=${value}`] : [])),
      output,
    ];
  };
}

async function extractAudio(media, settings, { signal, onProgress, onPhase }) {
  const { target } = settings;
  const audio = findFormat(media, settings.formatId);
  if (!audio?.hasAudio) throw new Error("Choose one of the available audio tracks.");
  const copies = (target === "m4a" && audio.audioCodecLabel === "AAC") || (target === "opus" && audio.audioCodecLabel === "Opus");
  const share = copies ? 0.95 : 0.55; // how much of the bar belongs to downloading
  onPhase?.("Downloading");
  const [source, cover] = await Promise.all([
    downloadFormat(audio, { signal, onProgress: (value) => onProgress?.(value * share) }),
    TAGGED.includes(target) ? coverArt(media, signal) : null,
  ]);
  const { artist, title } = trackInfo(media);
  onPhase?.(copies ? "Finishing" : "Converting");
  const convert = (withCover) => runFFmpeg({
    signal,
    ext: target,
    failure: `Could not create the ${target.toUpperCase()} file`,
    onStatus: (status) => onPhase?.(status || (copies ? "Finishing" : "Converting")),
    onProgress: (value) => onProgress?.(share + value * (1 - share)),
    inputs: [{ blob: source, ext: audio.container || "webm" }, ...(withCover ? [{ blob: cover, ext: "jpg" }] : [])],
    args: audioArguments({ target, bitrate: settings.bitrate, sourceCodec: audio.audioCodecLabel, tags: { title, artist }, hasCover: withCover }),
  });
  try {
    let bytes;
    try {
      bytes = await convert(Boolean(cover));
    } catch (error) {
      if (!cover || error?.name === "AbortError") throw error;
      bytes = await convert(false); // the song matters more than its cover
    }
    return new Blob([bytes], { type: MIME[target] });
  } finally {
    releaseSpooled(source);
  }
}

export async function extractMedia(media, settings, { signal, onProgress, onPhase } = {}) {
  throwIfAborted(signal);
  const options = { signal, onProgress, onPhase };
  const isVideo = ["mp4", "webm"].includes(settings.target);
  const blob = await (isVideo ? extractVideo : extractAudio)(media, settings, options);
  throwIfAborted(signal);
  onProgress?.(1);
  const base = isVideo ? media.title : trackInfo(media).name;
  return { blob, name: `${safeBaseName(base)}.${settings.target}` };
}

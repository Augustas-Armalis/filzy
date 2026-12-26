import { createSpool } from "@/lib/spool";

/* Video through the device's own encoder. Anything that already fits the new
   file is copied as it is, which takes seconds and loses nothing; only what has
   to change is encoded again. */

const CONTAINERS = {
  mp4: { format: "Mp4OutputFormat", video: ["avc"], audio: ["aac"] },
  m4v: { format: "Mp4OutputFormat", video: ["avc"], audio: ["aac"] },
  mov: { format: "MovOutputFormat", video: ["avc", "hevc"], audio: ["aac"] },
  ts: { format: "MpegTsOutputFormat", video: ["avc", "hevc"], audio: ["aac", "mp3"] },
  mkv: { format: "MkvOutputFormat", video: ["avc", "hevc", "vp9", "vp8", "av1"], audio: ["aac", "opus", "mp3", "vorbis", "flac"] },
  webm: { format: "WebMOutputFormat", video: ["vp9", "vp8", "av1"], audio: ["opus", "vorbis"] },
};

const TEST_CODECS = { avc: "avc1.640028", vp8: "vp8", hevc: "hvc1.1.6.L93.B0" };
const STALL_AFTER = 20_000;
const working = new Map();

// Some devices say they can encode, take the frames and never hand any back.
// A dozen test frames tell within a moment.
function respondsTo(codec) {
  return new Promise((resolve) => {
    let encoder;
    const settle = (works) => {
      clearTimeout(timer);
      resolve(works);
      try { encoder?.close(); } catch { /* already closed */ }
    };
    const timer = setTimeout(settle, 2000, false);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 1280;
      canvas.height = 720;
      const context = canvas.getContext("2d");
      encoder = new VideoEncoder({ output: () => {}, error: () => settle(false) });
      encoder.configure({ codec, width: 1280, height: 720, bitrate: 2_000_000, framerate: 30 });
      for (let index = 0; index < 12; index += 1) {
        context.fillStyle = index % 2 ? "#fff" : "#000";
        context.fillRect(0, 0, 1280, 720);
        const frame = new VideoFrame(canvas, { timestamp: index * 33_333 });
        encoder.encode(frame, { keyFrame: index === 0 });
        frame.close();
      }
      encoder.flush().then(() => settle(true), () => settle(false));
    } catch {
      settle(false);
    }
  });
}

// Where only the simpler H.264 profile answers, ask for that one instead.
async function encoderWorks(codec) {
  if (await respondsTo(TEST_CODECS[codec])) return true;
  if (codec !== "avc" || !await respondsTo("avc1.42001f")) return false;
  const { configure } = VideoEncoder.prototype;
  VideoEncoder.prototype.configure = function configureBaseline(config) {
    return configure.call(this, { ...config, codec: config.codec.replace(/^avc1\.6400/, "avc1.4200") });
  };
  return true;
}

function encoderReady(codec) {
  if (!working.has(codec)) working.set(codec, encoderWorks(codec));
  return working.get(codec);
}

export const canRemux = (container) => container in CONTAINERS;

/**
 * plan(source) returns what to change, given { fps, height, audioKbps, audioCodec, canEncodeAudio }:
 *   { height, fps, videoBitrate, audioBitrate, mute } — leave a field out to keep it.
 * With a `limit` in bytes it stops as soon as the result is clearly heading past
 * it, and resolves to { projected, height } instead of a file.
 * Rejects when this browser can't do it, so the caller can use ffmpeg instead.
 */
export async function transcodeVideo(file, { container, mime, name, plan, limit = 0, signal, onProgress }) {
  const media = await import("mediabunny");
  const { format, video: videoCodecs, audio: audioCodecs } = CONTAINERS[container];
  const input = new media.Input({ source: new media.BlobSource(file), formats: media.ALL_FORMATS });
  const spool = await createSpool(mime);
  let conversion = null;
  let finished = false;
  let written = 0;
  let projected = 0;
  let watchdog = 0;
  const cancel = () => void conversion?.cancel();
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    const videoTrack = await input.getPrimaryVideoTrack();
    const audioTrack = await input.getPrimaryAudioTrack();
    if (!videoTrack) throw new Error("No video track found.");
    const [stats, audioStats] = await Promise.all([videoTrack.computePacketStats(120), audioTrack?.computePacketStats(120)]);
    const canEncodeAudio = await media.canEncodeAudio(audioCodecs[0]);
    const change = plan({
      fps: stats.averagePacketRate,
      height: videoTrack.displayHeight,
      audioKbps: audioStats ? audioStats.averageBitrate / 1000 : 0,
      audioCodec: audioTrack?.codec,
      canEncodeAudio,
    });
    const keepsVideo = videoCodecs.includes(videoTrack.codec);
    const videoCodec = keepsVideo && !change.videoBitrate ? videoTrack.codec : videoCodecs[0] === "vp9" ? "vp8" : videoCodecs[0];
    const height = change.height && change.height < videoTrack.displayHeight ? Math.round(change.height / 2) * 2 : null;
    const fps = change.fps && change.fps < stats.averagePacketRate - 1 ? change.fps : null;
    const encodesVideo = videoCodec !== videoTrack.codec || change.videoBitrate || height || fps;
    if (encodesVideo && !await encoderReady(videoCodec)) throw new Error("This device's encoder doesn't respond.");
    const keepsAudio = audioTrack && audioCodecs.includes(audioTrack.codec) && !change.audioBitrate;

    conversion = await media.Conversion.init({
      input,
      output: new media.Output({
        format: new media[format]({ ...(container === "mp4" || container === "mov" || container === "m4v" ? { fastStart: false } : {}) }),
        target: new media.StreamTarget(new WritableStream({ write: ({ data, position }) => {
          written = Math.max(written, position + data.byteLength);
          return spool.write(data, position);
        } }), { chunked: true }),
      }),
      tracks: "primary",
      video: {
        codec: videoCodec,
        ...(encodesVideo ? {
          bitrate: change.videoBitrate || media.QUALITY_HIGH,
          hardwareAcceleration: videoCodec === "avc" ? "prefer-hardware" : "no-preference",
          keyFrameInterval: 5,
          ...(height ? { height } : {}),
          ...(fps ? { frameRate: fps } : {}),
        } : {}),
      },
      audio: change.mute || !audioTrack ? { discard: true }
        : keepsAudio ? { codec: audioTrack.codec }
        : { codec: audioCodecs[0], bitrate: change.audioBitrate || 192_000 },
      showWarnings: false,
    });
    const lost = conversion.discardedTracks.some(({ track, reason }) => reason !== "discarded_by_user" && (track === videoTrack || track === audioTrack));
    if (!conversion.isValid || lost) throw new Error("This video needs the compatibility engine.");
    if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    let stalled = false;
    let movedAt = Date.now();
    let beat = Date.now();
    watchdog = setInterval(() => {
      const now = Date.now();
      if (now - beat > 3000) movedAt = now; // the page itself was asleep
      beat = now;
      if (now - movedAt < STALL_AFTER) return;
      stalled = true;
      cancel();
    }, 1000);
    conversion.onProgress = (progress) => {
      movedAt = Date.now();
      if (limit && progress > 0.12 && progress < 0.8 && written / progress > limit * 1.15) {
        projected = written / progress;
        cancel();
      } else if (!projected) onProgress?.(Math.min(0.99, progress));
    };
    try {
      await conversion.execute();
    } catch (error) {
      if (!projected) throw error;
    }
    if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    if (stalled) throw new Error("This device's encoder stopped responding.");
    if (projected) return { projected, height: height || videoTrack.displayHeight };
    const blob = await spool.finish(name);
    finished = true;
    if (!blob.size) throw new Error("The encoder produced nothing.");
    return { blob, name, copied: !encodesVideo };
  } catch (error) {
    if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    throw error;
  } finally {
    clearInterval(watchdog);
    signal?.removeEventListener("abort", cancel);
    if (!finished) await spool.abort().catch(() => {});
    input.dispose();
  }
}

// Lazy, self-hosted ffmpeg.wasm pool shared by every tool.
// Vite emits the single-thread core and WASM as versioned Filzy assets, so
// conversions do not depend on a third-party CDN or cross-origin isolation.
// The core itself is single-threaded, so speed comes from running several
// engines side by side: each job borrows one engine and owns its progress,
// logs and cancellation.
import coreURL from "@ffmpeg/core?url";
import wasmURL from "@ffmpeg/core/wasm?url";
import classWorkerURL from "@ffmpeg/ffmpeg/worker?worker&url";
import { isPhone } from "@/lib/device";

export const FFMPEG_POOL_SIZE = isPhone()
  ? 1
  : Math.max(1, Math.min(4, Math.floor((globalThis.navigator?.hardwareConcurrency || 4) / 2)));

const engines = new Set(); // { ffmpeg, busy, logs, onProgress }
let waiting = [];
let jobId = 0;

function abortError() {
  return new DOMException("Conversion cancelled", "AbortError");
}

function failureDetail(engine) {
  return [...engine.logs].reverse().find((line) => /error|failed|invalid|unknown|not found|unable|unsupported/i.test(line));
}

async function startEngine(engine) {
  const { FFmpeg } = await import("@ffmpeg/ffmpeg");
  const ffmpeg = new FFmpeg();
  engine.ffmpeg = ffmpeg;
  ffmpeg.on("progress", ({ progress }) => {
    if (Number.isFinite(progress)) engine.onProgress?.(Math.max(0, Math.min(1, progress)));
  });
  ffmpeg.on("log", ({ message }) => {
    if (!message) return;
    engine.logs.push(message);
    if (engine.logs.length > 100) engine.logs.shift();
  });
  // "?worker&url" bundles the worker with everything it imports. A plain "?url"
  // copies the file alone, which works in development and hangs once deployed.
  await ffmpeg.load({ coreURL, wasmURL, classWorkerURL });
}

function wakeWaiting() {
  const resolvers = waiting;
  waiting = [];
  resolvers.forEach((resolve) => resolve());
}

function discard(engine) {
  engines.delete(engine);
  try {
    engine.ffmpeg?.terminate();
  } catch {
    /* already stopped */
  }
}

async function acquire(signal, onStatus) {
  while (true) {
    if (signal?.aborted) throw abortError();
    let engine = [...engines].find((candidate) => !candidate.busy);
    if (!engine && engines.size < FFMPEG_POOL_SIZE) {
      engine = { ffmpeg: null, busy: false, logs: [], onProgress: null };
      engines.add(engine);
    }
    if (engine) {
      engine.busy = true;
      return engine;
    }
    onStatus?.("Waiting for a free engine…");
    await new Promise((resolve) => {
      waiting.push(resolve);
      signal?.addEventListener("abort", resolve, { once: true });
    });
  }
}

/**
 * Run one ffmpeg command on a borrowed engine.
 *  inputs: [{ blob, ext }]            files, mounted read-only when possible
 *  args:   (inputPaths, output) => [] command line
 *  ext:    output extension
 * Resolves to a Uint8Array with the output file.
 */
export async function runFFmpeg({ inputs, args, ext, signal, onStatus, onProgress, failure = "Conversion failed" }) {
  const engine = await acquire(signal, onStatus);
  const token = `j${++jobId}`;
  const mountPoint = `/${token}`;
  const output = `${token}-out.${ext}`;
  const written = [];
  let mounted = false;
  let healthy = false;
  let stop = () => {};
  // terminate() leaves pending calls unanswered in some engine states, so the
  // job races against its own abort instead of trusting them to reject.
  const aborted = new Promise((_, reject) => {
    stop = () => {
      discard(engine);
      reject(abortError());
    };
  });
  aborted.catch(() => {});
  signal?.addEventListener("abort", stop, { once: true });

  const work = async () => {
    if (!engine.ffmpeg?.loaded) {
      onStatus?.("Starting engine…");
      await startEngine(engine);
    }
    const { ffmpeg } = engine;
    engine.logs = [];
    engine.onProgress = onProgress;

    const names = inputs.map(({ ext: inputExt }, index) => `in${index}.${inputExt || "bin"}`);
    let paths;
    try {
      // WORKERFS reads the file straight from disk instead of copying all of
      // it into the WASM heap, which is what made large files crash.
      await ffmpeg.createDir(mountPoint);
      await ffmpeg.mount("WORKERFS", { blobs: inputs.map(({ blob }, index) => ({ name: names[index], data: blob })) }, mountPoint);
      mounted = true;
      paths = names.map((name) => `${mountPoint}/${name}`);
    } catch {
      paths = names.map((name) => `${token}-${name}`);
      for (let index = 0; index < inputs.length; index += 1) {
        await ffmpeg.writeFile(paths[index], new Uint8Array(await inputs[index].blob.arrayBuffer()));
        written.push(paths[index]);
      }
    }
    onStatus?.("");
    const exitCode = await ffmpeg.exec(args(paths, output));
    healthy = true;
    if (exitCode !== 0) {
      const detail = failureDetail(engine);
      throw new Error(detail ? `${failure}: ${detail}` : failure);
    }
    const data = await ffmpeg.readFile(output);
    if (!data?.byteLength) throw new Error(failure);
    return data;
  };

  try {
    if (signal?.aborted) throw abortError();
    return await Promise.race([work(), aborted]);
  } catch (error) {
    if (signal?.aborted || error?.name === "AbortError") throw abortError();
    if (error instanceof Error) throw error;
    throw new Error(typeof error === "string" && error ? error : failure);
  } finally {
    signal?.removeEventListener("abort", stop);
    engine.onProgress = null;
    if (healthy && engines.has(engine)) {
      const { ffmpeg } = engine;
      await ffmpeg.deleteFile(output).catch(() => {});
      for (const path of written) await ffmpeg.deleteFile(path).catch(() => {});
      if (mounted) await ffmpeg.unmount(mountPoint).catch(() => {});
      await ffmpeg.deleteDir(mountPoint).catch(() => {});
      engine.busy = false;
    } else {
      // A crashed or cancelled engine keeps its corrupted heap; start clean.
      discard(engine);
    }
    wakeWaiting();
  }
}

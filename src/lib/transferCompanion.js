import { isPhone } from "./device";
import { allowSleep, preventSleep } from "./wakelock";

const LINK_API = import.meta.env.VITE_DROP_API || "https://filzy-signaling.sendfilzy-cdf.workers.dev";
export const MAX_TRANSFER_BYTES = 900 * 1024 ** 2;
const MAX_TRANSFER_FILES = 500;
const UPLOAD_CHUNK_BYTES = 1024 ** 2;
const jobs = new Map();

export class TransferError extends Error {
  constructor(message, { code = "", status = 0 } = {}) {
    super(message);
    this.name = "TransferError";
    this.code = code;
    this.status = status;
  }
}

function randomToken(bytes = 32) {
  const values = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...values)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function randomJobId() {
  return crypto.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

async function apiRequest(path, { method = "POST", body, owner, signal } = {}) {
  let response;
  try {
    response = await fetch(`${LINK_API}${path}`, {
      method,
      signal,
      headers: {
        "content-type": "application/json",
        ...(owner ? { "x-owner-secret": owner } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new TransferError("The Filzy upload service could not be reached. Check your connection and try again.", { code: "OFFLINE" });
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = response.status === 429
      ? "The free upload allowance is busy right now. Try again shortly."
      : payload.error || "The upload could not finish. Try again.";
    throw new TransferError(message, { status: response.status });
  }
  return payload;
}

// A phone switching networks, a sleeping laptop or a busy server should pause an
// upload, not kill it. Every part is retried on its own, and a transfer that
// still fails keeps its finished parts so "Try again" continues from there.
const PART_ATTEMPTS = 8;
const STALL_MS = 45_000;
const RESUME_WINDOW_MS = 20 * 60 * 1000;
const resumable = new Map();

function abortError() {
  return new DOMException("Transfer cancelled", "AbortError");
}

function isRetryable(error) {
  if (error?.name === "AbortError" || error?.code === "UNREADABLE") return false;
  return !error?.status || error.status === 408 || error.status === 429 || error.status >= 500;
}

function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const stop = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal?.addEventListener("abort", stop, { once: true });
  });
}

async function waitForNetwork(signal) {
  const deadline = Date.now() + 5 * 60 * 1000;
  while (navigator.onLine === false && Date.now() < deadline) await pause(1000, signal);
}

export async function withRetry(task, { signal, attempts = PART_ATTEMPTS, baseDelay = 500 } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    if (signal?.aborted) throw abortError();
    try {
      return await task();
    } catch (error) {
      if (signal?.aborted) throw abortError();
      if (!isRetryable(error) || attempt >= attempts) throw error;
      await waitForNetwork(signal);
      await pause(Math.min(8000, baseDelay * 2 ** (attempt - 1)) * (0.75 + Math.random() * 0.5), signal);
    }
  }
}

function uploadChunk(url, bytes, { owner, signal, onProgress }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const xhr = new XMLHttpRequest();
    let stallTimer = 0;
    let stalled = false;
    const stop = () => xhr.abort();
    const alive = () => {
      clearTimeout(stallTimer);
      stallTimer = setTimeout(() => {
        stalled = true;
        xhr.abort();
      }, STALL_MS);
    };
    const settle = (finish, value) => {
      clearTimeout(stallTimer);
      signal?.removeEventListener("abort", stop);
      finish(value);
    };
    const offline = () => new TransferError("The connection stopped during upload. Try again to continue where it left off.", { code: "OFFLINE" });
    signal?.addEventListener("abort", stop, { once: true });
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", "application/octet-stream");
    xhr.setRequestHeader("x-owner-secret", owner);
    xhr.upload.onprogress = (event) => {
      alive();
      onProgress?.(event.loaded);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return settle(resolve);
      let message = "A file upload could not finish. Try again.";
      try { message = JSON.parse(xhr.responseText)?.error || message; } catch { /* keep the useful fallback */ }
      settle(reject, new TransferError(message, { status: xhr.status }));
    };
    xhr.onerror = () => settle(reject, offline());
    xhr.onabort = () => settle(reject, stalled ? offline() : abortError());
    alive();
    xhr.send(bytes);
  });
}

async function readPart(file, start, end) {
  try {
    // Sending plain bytes avoids mobile Safari failing on sliced photo files.
    return await file.slice(start, end).arrayBuffer();
  } catch {
    throw new TransferError(`${file.name} can no longer be read. Add it again.`, { code: "UNREADABLE" });
  }
}

function listParts(files) {
  return files.flatMap((file, fileIndex) => Array.from(
    { length: Math.max(1, Math.ceil(file.size / UPLOAD_CHUNK_BYTES)) },
    (_, part) => {
      const start = part * UPLOAD_CHUNK_BYTES;
      const end = Math.min(file.size, start + UPLOAD_CHUNK_BYTES);
      return { key: `${fileIndex}:${part}`, file, fileIndex, part, start, end, size: end - start };
    },
  ));
}

async function uploadParts(files, session, { signal, onProgress }) {
  const parts = listParts(files);
  let settledBytes = parts.reduce((sum, part) => sum + (session.done.has(part.key) ? part.size : 0), 0);
  const queue = parts.filter((part) => !session.done.has(part.key));
  const inFlight = new Map();
  const report = () => onProgress?.(settledBytes + [...inFlight.values()].reduce((sum, value) => sum + value, 0));
  report();

  // One failing lane stops the others, so nothing keeps uploading unseen.
  const lanes = new AbortController();
  const stop = () => lanes.abort();
  if (signal?.aborted) stop();
  signal?.addEventListener("abort", stop, { once: true });
  const lane = async () => {
    while (queue.length) {
      const { key, file, fileIndex, part, start, end, size } = queue.shift();
      const url = `${LINK_API}/store/${encodeURIComponent(session.transferId)}/files/${fileIndex}/chunks/${part}`;
      await withRetry(async () => {
        const bytes = await readPart(file, start, end);
        try {
          await uploadChunk(url, bytes, {
            owner: session.ownerSecret,
            signal: lanes.signal,
            onProgress: (loaded) => {
              inFlight.set(key, Math.min(loaded, size));
              report();
            },
          });
        } finally {
          inFlight.delete(key);
        }
      }, { signal: lanes.signal });
      session.done.add(key);
      settledBytes += size;
      report();
    }
  };
  let failure = null;
  const guarded = () => lane().catch((error) => {
    failure ||= error;
    stop();
  });
  await Promise.all(Array.from({ length: Math.min(isPhone() ? 4 : 6, Math.max(1, queue.length)) }, guarded));
  signal?.removeEventListener("abort", stop);
  if (signal?.aborted) throw abortError();
  if (failure) throw failure;
}

function transferFingerprint(files, expiresInDays) {
  return JSON.stringify([Number(expiresInDays), files.map((file) => [file.name, file.size, file.lastModified || 0])]);
}

function discardSession(session) {
  clearTimeout(session.expiry);
  if (resumable.get(session.fingerprint) === session) resumable.delete(session.fingerprint);
  apiRequest(`/store/${encodeURIComponent(session.transferId)}`, { method: "DELETE", owner: session.ownerSecret }).catch(() => {});
}

export function hostedTransferId(value) {
  try {
    const url = new URL(value);
    if (!/(^|\.)storage\.to$/i.test(url.hostname)) return "";
    const id = (url.pathname.match(/^\/c\/([A-Za-z0-9_-]+)/) || [])[1] || "";
    return id ? `t-${id}` : "";
  } catch {
    return "";
  }
}

export function flattenTransferItems(items) {
  return items.flatMap((item) => item.kind === "folder" ? item.files : [item.file]).filter(Boolean);
}

export async function startHostedTransfer({ items, expiresInDays = 7, maxDownloads = 0, onProgress, onState, signal }) {
  const files = flattenTransferItems(items);
  if (!files.length) throw new TransferError("Add at least one file first.");
  if (files.length > MAX_TRANSFER_FILES) throw new TransferError(`Choose up to ${MAX_TRANSFER_FILES} files per transfer.`);
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  if (totalBytes > MAX_TRANSFER_BYTES) throw new TransferError("A Drop or Pool upload can contain up to 900 MB. Use Beam to send bigger files, it has no size limit.");
  if (![1, 7].includes(Number(expiresInDays))) throw new TransferError("Choose a 1 or 7 day expiry.");
  if (maxDownloads && (!Number.isInteger(Number(maxDownloads)) || Number(maxDownloads) < 1 || Number(maxDownloads) > 1000)) {
    throw new TransferError("Choose a download limit between 1 and 1000.");
  }

  const fingerprint = transferFingerprint(files, expiresInDays);
  let session = resumable.get(fingerprint);
  if (session) {
    clearTimeout(session.expiry);
    resumable.delete(fingerprint);
  }

  const id = randomJobId();
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort, { once: true });
  const job = { id, state: "opening", transferProgress: 0, transferUrl: "", error: "", controller };
  jobs.set(id, job);
  const publish = () => onState?.({ ...job, controller: undefined });
  publish();
  void preventSleep(`upload-${id}`);

  const open = async () => {
    const next = { fingerprint, transferId: randomToken(24), ownerSecret: randomToken(32), done: new Set() };
    await withRetry(() => apiRequest(`/store/${encodeURIComponent(next.transferId)}/init`, {
      owner: next.ownerSecret,
      signal: controller.signal,
      body: {
        ownerSecret: next.ownerSecret,
        expiresInDays: Number(expiresInDays),
        files: files.map((file) => ({ name: file.name, size: file.size, kind: file.type || "application/octet-stream" })),
      },
    }).catch((error) => {
      // The first answer got lost, but the upload was created.
      if (error?.status !== 409) throw error;
    }), { signal: controller.signal, attempts: 5 });
    return next;
  };
  const send = async () => {
    job.state = "uploading";
    publish();
    let shown = -1;
    await uploadParts(files, session, {
      signal: controller.signal,
      onProgress: (loaded) => {
        const progress = totalBytes ? Math.min(1, loaded / totalBytes) : 1;
        if (Math.abs(progress - shown) < 0.002 && progress < 1) return;
        shown = progress;
        job.transferProgress = progress;
        onProgress?.(progress);
        publish();
      },
    });
    await withRetry(() => apiRequest(`/store/${encodeURIComponent(session.transferId)}/complete`, {
      owner: session.ownerSecret,
      signal: controller.signal,
      body: {},
    }), { signal: controller.signal, attempts: 5 });
  };

  try {
    const resumed = Boolean(session);
    session ||= await open();
    try {
      await send();
    } catch (error) {
      // The half-finished upload is gone on the server: start over once.
      if (!resumed || ![404, 409, 410].includes(error?.status)) throw error;
      session = await open();
      await send();
    }

    job.state = "complete";
    job.transferProgress = 1;
    job.transferUrl = `filzy:${session.transferId}`;
    job.access = {
      provider: "filzy",
      transferId: session.transferId,
      files: files.map((file) => ({ name: file.name })),
    };
    onProgress?.(1);
    publish();
    return { ...job, controller: undefined };
  } catch (error) {
    if (error?.name === "AbortError") {
      if (session) discardSession(session);
      job.state = "cancelled";
      throw error;
    }
    if (session) {
      const kept = session;
      resumable.set(fingerprint, kept);
      kept.expiry = setTimeout(() => discardSession(kept), RESUME_WINDOW_MS);
    }
    job.state = "error";
    job.error = error?.message || "The upload could not finish. Try again.";
    throw new TransferError(job.error, { code: error?.code, status: error?.status });
  } finally {
    signal?.removeEventListener("abort", abort);
    void allowSleep(`upload-${id}`);
  }
}

export async function waitForHostedTransfer(id, { onState, signal } = {}) {
  if (signal?.aborted) throw new DOMException("Transfer cancelled", "AbortError");
  const job = jobs.get(id);
  if (!job) throw new TransferError("This upload is no longer available.");
  const value = { ...job, controller: undefined };
  onState?.(value);
  if (job.state === "complete") return value;
  if (job.state === "cancelled") throw new DOMException("Transfer cancelled", "AbortError");
  throw new TransferError(job.error || "The upload could not finish. Try again.");
}

export async function cancelTransferJob(id) {
  const job = jobs.get(id);
  if (!job) return { ok: true };
  job.state = "cancelled";
  job.controller.abort();
  return { ok: true };
}

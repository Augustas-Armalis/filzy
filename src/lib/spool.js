/* Disk-backed scratch files (Origin Private File System) with an in-memory
   fallback. Used wherever a large file arrives in pieces: P2P downloads, media
   extraction and muxing.

   Important: a File returned by OPFS getFile() is a *reference* to the entry,
   not a copy. Removing the entry makes every later read fail with
   NotFoundError, so entries are only removed by releaseSpooled(), when the page
   goes away, or by the stale sweep on a later visit. */

const PREFIX = "filzy-spool-";
const STALE_AFTER = 12 * 60 * 60 * 1000;
const liveEntries = new Set();
const entryByBlob = new WeakMap();
let sweepStarted = false;

async function opfsRoot() {
  if (typeof navigator === "undefined") return null;
  return (await navigator.storage?.getDirectory?.()) || null;
}

function entryTimestamp(name) {
  const stamp = name.startsWith(PREFIX) ? Number(name.slice(PREFIX.length).split("-")[0]) : NaN;
  if (Number.isFinite(stamp)) return stamp;
  // Files left behind by the previous extractor.
  return name.startsWith("filzy-extract-") ? 0 : NaN;
}

async function sweepStaleEntries(root) {
  if (sweepStarted || !root.keys) return;
  sweepStarted = true;
  try {
    const stale = [];
    for await (const name of root.keys()) {
      const stamp = entryTimestamp(name);
      if (Number.isFinite(stamp) && !liveEntries.has(name) && Date.now() - stamp > STALE_AFTER) stale.push(name);
    }
    await Promise.all(stale.map((name) => root.removeEntry(name).catch(() => {})));
  } catch {
    /* Cleanup is best-effort. */
  }
}

async function removeEntry(name) {
  liveEntries.delete(name);
  const root = await opfsRoot().catch(() => null);
  await root?.removeEntry(name).catch(() => {});
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return; // the page may come back from the back/forward cache
    for (const name of liveEntries) void removeEntry(name);
  });
}

/** In-memory spool. Consecutive writes are folded into Blobs so the JS heap
    never holds the whole file. Used by browsers without writable OPFS files. */
export function createMemorySpool(mimeType = "application/octet-stream", foldBytes = 8 * 1024 * 1024) {
  let runs = []; // { position, size, parts: Array<Uint8Array | Blob>, loose }
  return {
    diskBacked: false,
    async write(data, position) {
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
      if (!bytes.byteLength) return;
      let run = runs.find((entry) => entry.position + entry.size === position);
      if (!run) {
        run = { position, size: 0, parts: [], loose: 0 };
        runs.push(run);
      }
      run.parts.push(bytes.slice());
      run.size += bytes.byteLength;
      run.loose += bytes.byteLength;
      if (run.loose >= foldBytes) {
        run.parts = [new Blob(run.parts)];
        run.loose = 0;
      }
    },
    async finish(name) {
      runs.sort((a, b) => a.position - b.position);
      const file = new File(runs.flatMap((run) => run.parts), name, { type: mimeType });
      runs = [];
      return file;
    },
    async abort() {
      runs = [];
    },
  };
}

export async function createSpool(mimeType = "application/octet-stream") {
  let entryName = "";
  try {
    const root = await opfsRoot();
    if (!root) throw new Error("OPFS unavailable");
    void sweepStaleEntries(root);
    entryName = `${PREFIX}${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`;
    liveEntries.add(entryName);
    const handle = await root.getFileHandle(entryName, { create: true });
    const writable = await handle.createWritable();
    let closed = false;
    return {
      diskBacked: true,
      write(data, position) {
        // Safari writes the whole buffer behind a view, not just the view.
        const partial = ArrayBuffer.isView(data) && data.byteLength !== data.buffer.byteLength;
        return writable.write({ type: "write", position, data: partial ? data.slice() : data });
      },
      async finish(name) {
        if (!closed) {
          closed = true;
          await writable.close();
        }
        const file = new File([await handle.getFile()], name, { type: mimeType });
        entryByBlob.set(file, entryName);
        return file;
      },
      async abort() {
        if (!closed) {
          closed = true;
          await writable.abort().catch(() => {});
        }
        await removeEntry(entryName);
      },
    };
  } catch {
    if (entryName) void removeEntry(entryName);
    return createMemorySpool(mimeType);
  }
}

/** Free the disk space behind a finished file once nothing reads it anymore. */
export function releaseSpooled(blob) {
  const name = blob && entryByBlob.get(blob);
  if (!name) return;
  entryByBlob.delete(blob);
  void removeEntry(name);
}

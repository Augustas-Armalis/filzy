import { useEffect, useRef, useState } from "react";
import { isIOS, isPhone } from "@/lib/device";
import { formatByValue } from "@/lib/formats";
import { shareFiles } from "@/lib/save";
import { createSpool, releaseSpooled } from "@/lib/spool";
import { allowSleep, preventSleep } from "@/lib/wakelock";
import { downloadBlob, downloadUrls, zipBlobs } from "@/lib/zip";

const MB = 1024 * 1024;
const LIMIT = isIOS() ? 600 * MB : 1500 * MB; // above this the browser saves each file itself

const baseName = (name) => name.split("/").pop();
const typeOf = (file) => (file.kind?.includes("/") && file.kind) || formatByValue(file.name.split(".").pop().toLowerCase())?.mime || "application/octet-stream";

// One file into scratch storage. A dropped connection carries on where it was.
async function fetchFile(file, signal, onBytes) {
  const spool = await createSpool(typeOf(file));
  let offset = 0;
  try {
    for (let attempt = 0; ; attempt += 1) {
      try {
        const response = await fetch(file.url, { signal, headers: offset ? { Range: `bytes=${offset}-` } : {} });
        if (!response.ok) throw Object.assign(new Error("A file is no longer available."), { fatal: response.status < 500 });
        if (offset && response.status !== 206) { onBytes(-offset); offset = 0; }
        const reader = response.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          await spool.write(value, offset);
          offset += value.byteLength;
          onBytes(value.byteLength);
        }
        if (file.size && offset < file.size) throw new Error("The connection was interrupted.");
        return await spool.finish(baseName(file.name));
      } catch (error) {
        if (signal.aborted || error.fatal || attempt >= 5) throw error;
        await new Promise((resolve) => { setTimeout(resolve, 600 * 2 ** attempt); });
      }
    }
  } catch (error) {
    await spool.abort();
    throw error;
  }
}

/* "Download all" for files behind links. iPhones drop every download but one,
   so there everything is collected first and saved together from the share
   sheet. Computers get one ZIP, Android its normal downloads.
   files: [{ name, size, kind, url }] */
export function useStoredFiles(files, zipName) {
  const [state, setState] = useState({ phase: "idle", progress: 0, error: "" });
  const collected = useRef([]);
  const job = useRef(null);
  const key = files.map((file) => file.url).join();
  const total = files.reduce((sum, file) => sum + (file.size || 0), 0);
  const count = files.length;
  const oversize = isIOS() && count > 1 && total > LIMIT;

  useEffect(() => () => {
    job.current?.abort();
    const blobs = collected.current;
    collected.current = [];
    setTimeout(() => blobs.forEach(releaseSpooled), 10 * 60 * 1000); // a save may still be copying
    setState({ phase: "idle", progress: 0, error: "" });
  }, [key]);

  const collect = async () => {
    const controller = new AbortController();
    job.current = controller;
    let received = 0;
    setState({ phase: "loading", progress: 0, error: "" });
    void preventSleep("stored-files");
    try {
      const blobs = [];
      for (const file of files) {
        blobs.push(await fetchFile(file, controller.signal, (bytes) => {
          received += bytes;
          const progress = Math.min(1, received / (total || 1));
          setState((value) => (Math.floor(value.progress * 100) === Math.floor(progress * 100) ? value : { ...value, progress }));
        }));
      }
      if (controller.signal.aborted) return;
      collected.current = blobs;
      if (isIOS()) {
        // Quick ones still count as part of the tap; otherwise it takes one more.
        const shared = await shareFiles(blobs);
        setState({ phase: shared ? "saved" : "ready", progress: 1, error: "" });
        return;
      }
      setState({ phase: "packing", progress: 1, error: "" });
      downloadBlob(zipName, await zipBlobs(blobs.map((blob, index) => ({ name: files[index].name, blob }))));
      setState({ phase: "saved", progress: 1, error: "" });
    } catch (error) {
      if (!controller.signal.aborted) setState({ phase: "idle", progress: 0, error: error?.message || "The download stopped. Try again." });
    } finally {
      void allowSleep("stored-files");
    }
  };

  const run = async () => {
    if (!count) return;
    if (collected.current.length && isIOS()) {
      if (await shareFiles(collected.current)) setState((value) => ({ ...value, phase: "saved" }));
      else for (const blob of collected.current) downloadBlob(blob.name, blob);
      return;
    }
    const native = isIOS() ? !navigator.canShare || total > LIMIT : isPhone() || count === 1 || total > LIMIT;
    if (native) await downloadUrls(files.map((file) => file.url));
    else await collect();
  };

  const files_ = count === 1 ? "file" : `${count} files`;
  const label = oversize ? "Tap a file to save it"
    : state.phase === "loading" ? `Downloading ${Math.floor(state.progress * 100)}%`
    : state.phase === "packing" ? "Packing…"
    : state.phase === "ready" ? `Save ${files_}`
    : state.phase === "saved" ? "Save again"
    : count === 1 ? "Download" : "Download all";
  return { run, label, progress: state.phase === "loading" ? state.progress : undefined, error: state.error, busy: ["loading", "packing"].includes(state.phase) || oversize, ready: state.phase === "ready" };
}

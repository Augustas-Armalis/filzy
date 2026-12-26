/* Keep the tab awake while something important runs: a live beam (your device is
   the server) or an upload. Browsers release the lock when the tab is hidden, so
   we re-acquire on visibilitychange. No-ops where the Wake Lock API is
   unavailable (the UI copy stays honest about that). */

let wakeLock = null;
const holders = new Set();
let listening = false;

async function acquire() {
  try {
    if ("wakeLock" in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener?.("release", () => {
        wakeLock = null;
      });
      if (!holders.size) await release();
    }
  } catch {
    /* user agent may reject (e.g. tab not visible) — handled by re-acquire */
  }
}

async function release() {
  const lock = wakeLock;
  wakeLock = null;
  try {
    await lock?.release();
  } catch {
    /* noop */
  }
}

function onVisibility() {
  if (holders.size && document.visibilityState === "visible" && !wakeLock) void acquire();
}

export async function preventSleep(holder = "beam") {
  holders.add(holder);
  if (!listening) {
    document.addEventListener("visibilitychange", onVisibility);
    listening = true;
  }
  await acquire();
}

export async function allowSleep(holder = "beam") {
  holders.delete(holder);
  if (holders.size) return;
  if (listening) {
    document.removeEventListener("visibilitychange", onVisibility);
    listening = false;
  }
  await release();
}

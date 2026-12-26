/*
  Totals for AFilm: visits, films played, and how many are here right now. The
  worker adds one to a day's total for the film, the country, the kind of device
  and the site you came from, each on its own. No ID is stored anywhere, so the
  totals cannot be put back together into a person.
*/
export const MOVIE_ANALYTICS_ADMIN_TOKEN_KEY = "afilm-admin-token-v1";
export const MOVIE_ANALYTICS_API_DEFAULT = "https://filzy-signaling.sendfilzy-cdf.workers.dev";
const VISIT_KEY = "afilm-visit-counted";
// What earlier versions left behind to recognise a browser.
const OLD_KEYS = ["afilm-analytics-visitor-v1", "afilm-analytics-session-v1"];

export function resolveMovieAnalyticsApi() {
  const configured = String(import.meta.env.VITE_AFILM_ANALYTICS_API || "").trim().replace(/\/$/, "");
  if (configured) return configured;
  if (import.meta.env.PROD) return MOVIE_ANALYTICS_API_DEFAULT;
  return "";
}

// Plain text needs no permission round trip, which matters for a small ping.
export async function postCount(api, payload) {
  if (!api) return false;
  try {
    const response = await fetch(`${api}/afilm/analytics/collect`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify(payload),
      keepalive: true,
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    return response.ok;
  } catch {
    return false;
  }
}

const BEEN_KEY = "afilm-last-visit";
const today = () => new Date().toISOString().slice(0, 10);
// Only the name of the site, never the page or the search behind it.
function cameFrom() {
  try {
    const { hostname } = new URL(document.referrer);
    return hostname === window.location.hostname ? "" : hostname.replace(/^www\./, "");
  } catch { return ""; }
}

export function countVisit(api = resolveMovieAnalyticsApi()) {
  let last = null;
  try {
    for (const key of OLD_KEYS) { window.localStorage.removeItem(key); window.sessionStorage.removeItem(key); }
    if (window.sessionStorage.getItem(VISIT_KEY)) return Promise.resolve(false);
    window.sessionStorage.setItem(VISIT_KEY, "1");
    // The device remembers the day, so the same person is counted once a day
    // and the server never has to recognise anyone.
    last = window.localStorage.getItem(BEEN_KEY);
    window.localStorage.setItem(BEEN_KEY, today());
  } catch { /* Storage is optional. */ }
  return postCount(api, { count: "visit", first: !last, today: last === today(), from: cameFrom() });
}

const PING_MS = 30_000;
const live = { film: null, playing: false, changed: null };
export function setWatching(media, playing = false) {
  const film = media?.id ? { type: media.mediaType === "tv" ? "tv" : "movie", id: String(media.id), title: String(media.title || "Untitled").slice(0, 180) } : null;
  if (film?.id === live.film?.id && film?.title === live.film?.title && playing === live.playing) return;
  Object.assign(live, { film, playing });
  live.changed?.();
}

/** Says "someone is here" while the page is open. The tag is random, lives in
 *  this page's memory only and is gone when it closes. */
export function startPresence(api = resolveMovieAnalyticsApi()) {
  if (!api) return () => {};
  const tag = Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  let soon = 0;
  let here = false;
  const ping = () => {
    if (document.hidden && !live.playing) return;
    here = true;
    postCount(api, { count: "here", tag, film: live.film, playing: live.playing });
  };
  const change = () => { window.clearTimeout(soon); soon = window.setTimeout(ping, 1500); };
  const leave = () => { if (here) { here = false; postCount(api, { count: "gone", tag }); } };
  const look = () => { if (document.hidden) { if (!live.playing) leave(); } else change(); };
  live.changed = change;
  change();
  const timer = window.setInterval(ping, PING_MS);
  document.addEventListener("visibilitychange", look);
  window.addEventListener("pagehide", leave);
  return () => {
    window.clearTimeout(soon);
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", look);
    window.removeEventListener("pagehide", leave);
    if (live.changed === change) live.changed = null;
    leave();
  };
}

const played = new Set();
// Once per film or episode for as long as the page is open.
export function countPlay(media, api = resolveMovieAnalyticsApi()) {
  if (!media?.id) return Promise.resolve(false);
  const type = media.mediaType === "tv" ? "tv" : "movie";
  const key = [type, media.id, media.season || 0, media.episode || 0].join(":");
  if (played.has(key)) return Promise.resolve(false);
  played.add(key);
  return postCount(api, { count: "play", media: { type, id: String(media.id), title: String(media.title || "Untitled").slice(0, 180) } });
}

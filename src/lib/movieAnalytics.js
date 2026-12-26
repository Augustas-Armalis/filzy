/*
  Plain counters for AFilm: a visit, and a film that was played. No ID, no
  device, no place, nothing about who. The worker only adds one to a day's total.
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

export async function postCount(api, payload) {
  if (!api) return false;
  try {
    const response = await fetch(`${api}/afilm/analytics/collect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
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

export function countVisit(api = resolveMovieAnalyticsApi()) {
  try {
    for (const key of OLD_KEYS) { window.localStorage.removeItem(key); window.sessionStorage.removeItem(key); }
    if (window.sessionStorage.getItem(VISIT_KEY)) return Promise.resolve(false);
    window.sessionStorage.setItem(VISIT_KEY, "1");
  } catch { /* Storage is optional. */ }
  return postCount(api, { count: "visit" });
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

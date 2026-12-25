import { fetchCinemeta, interleave, normalizeCinemetaMedia } from "@/lib/movie";

const PAGE_SIZE = 50;
// Full pages sometimes arrive a title or two short.
const FULL_PAGE = 40;
// The source has no all-time ranking, so "Top rated" ranks wide slices of the
// popular feed and keeps the strong titles.
const RATED_PAGES = 4;
const RATED_FLOOR = 7.5;
const HOME_CACHE_KEY = "afilm-home-v2";
const DAY = 86_400_000;
const pages = new Map();

export const GENRES = [
  "Action", "Adventure", "Animation", "Comedy", "Crime", "Documentary", "Drama", "Family", "Fantasy",
  "History", "Horror", "Mystery", "Romance", "Sci-Fi", "Sport", "Thriller", "War", "Western",
];

export const SORTS = [
  { id: "popular", label: "Popular" },
  { id: "new", label: "Newest" },
  { id: "rated", label: "Top rated" },
];

export function mediaKey(media) {
  return `${media.mediaType}:${media.id}`;
}

export function uniqueMedia(items) {
  const seen = new Set();
  return items.filter((item) => {
    const key = mediaKey(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// The catalog lists announced titles next to released ones. A title counts as
// out when its date has passed, or when it is undated but people have rated it.
export function isReleased(media, now = Date.now()) {
  const date = Date.parse(media.released || "");
  if (Number.isFinite(date)) return date <= now;
  return Boolean(media.rating) || (media.year ? media.year < new Date(now).getFullYear() : false);
}

export function newReleases(items, { now = Date.now(), days = 150, limit = 30 } = {}) {
  return uniqueMedia(items)
    .filter((item) => {
      const date = Date.parse(item.released || "");
      return Number.isFinite(date) && date <= now && date > now - days * DAY && item.image && item.rating;
    })
    .sort((a, b) => Date.parse(b.released) - Date.parse(a.released))
    .slice(0, limit);
}

function feedPath(type, { sort, genre, year }, skip) {
  const paging = skip ? `skip=${skip}` : "";
  const build = (id, filter) => {
    const extra = [filter && `genre=${encodeURIComponent(filter)}`, paging].filter(Boolean).join("&");
    return `/catalog/${type}/${id}${extra ? `/${extra}` : ""}.json`;
  };
  if (year) return build("year", String(year));
  if (sort === "new") return build("year", String(new Date().getFullYear()));
  return build("top", genre);
}

async function fetchTypePage(type, filters, page) {
  const path = feedPath(type, filters, page * PAGE_SIZE);
  if (!pages.has(path)) {
    const request = fetchCinemeta(path).then((items) => ({
      size: items.length,
      items: items.map((item) => normalizeCinemetaMedia(item, type)).filter(Boolean),
    }));
    request.catch(() => pages.delete(path));
    pages.set(path, request);
  }
  return pages.get(path);
}

export function matchesFilters(media, { genre, year }) {
  if (genre && !(media.genres || []).includes(genre)) return false;
  return !year || media.year === Number(year);
}

export async function fetchFeed({ view = "all", sort = "popular", genre = "", year = "", page = 0 } = {}) {
  const types = view === "movie" ? ["movie"] : view === "tv" ? ["series"] : ["movie", "series"];
  const rated = sort === "rated";
  const wanted = rated ? Array.from({ length: RATED_PAGES }, (_, index) => page * RATED_PAGES + index) : [page];
  const settled = await Promise.allSettled(types.flatMap((type) => wanted.map(async (number) => ({ type, ...(await fetchTypePage(type, { sort, genre, year }, number)) }))));
  const results = settled.filter((item) => item.status === "fulfilled").map((item) => item.value);
  if (!results.length) throw new Error("The live catalog is unavailable right now.");
  const lists = types.map((type) => results.filter((result) => result.type === type).flatMap((result) => result.items)
    .filter((item) => isReleased(item) && matchesFilters(item, { genre, year }) && (!rated || Number(item.rating) >= RATED_FLOOR)));
  let items = lists.length > 1 ? interleave(lists[0], lists[1]) : lists[0];
  if (sort === "new") items = [...items].sort((a, b) => (Date.parse(b.released) || 0) - (Date.parse(a.released) || 0));
  if (rated) items = [...items].sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
  return { items: uniqueMedia(items), hasMore: results.some((result) => result.size >= FULL_PAGE) };
}

export function loadCachedHome() {
  try {
    const cached = JSON.parse(window.localStorage.getItem(HOME_CACHE_KEY));
    return Array.isArray(cached?.popular) && cached.popular.length ? cached : null;
  } catch {
    return null;
  }
}

export async function fetchHome() {
  const year = new Date().getFullYear();
  const [popular, latest, latestMore, previous] = await Promise.allSettled([
    fetchFeed({ view: "all" }),
    fetchFeed({ view: "movie", year }),
    fetchFeed({ view: "movie", year, page: 1 }),
    // Early in January the new-release window still sits in last year.
    new Date().getMonth() < 4 ? fetchFeed({ view: "movie", year: year - 1 }) : Promise.resolve({ items: [] }),
  ]);
  if (popular.status !== "fulfilled") throw popular.reason;
  const recent = [latest, latestMore, previous].flatMap((result) => (result.status === "fulfilled" ? result.value.items : []));
  const home = {
    popular: popular.value.items,
    fresh: newReleases([...recent, ...popular.value.items.filter((item) => item.mediaType === "movie")]),
  };
  try {
    window.localStorage.setItem(HOME_CACHE_KEY, JSON.stringify({
      popular: home.popular.slice(0, 36).map(slim),
      fresh: home.fresh.map(slim),
    }));
  } catch {
    // Private mode or a full disk only costs the instant first paint.
  }
  return home;
}

function slim({ cast, director, popularity, ...media }) {
  return media;
}

export function posterUrl(url, size) {
  return String(url || "").replace(/(metahub\.space\/poster\/)(?:small|medium|large)/, `$1${size}`);
}

// The small backdrop is about 20 KB against 1 MB, and plenty for thumbnails.
export function backdropUrl(url, size = "small") {
  return String(url || "").replace(/(metahub\.space\/background\/)(?:small|medium|large)/, `$1${size}`);
}

function normalizeText(value) {
  return String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

// Local titles answer while the network request is still in flight.
export function rankMedia(items, query, type = "all") {
  const term = normalizeText(query);
  if (!term) return [];
  return uniqueMedia(items)
    .filter((item) => type === "all" || item.mediaType === type)
    .map((item, index) => {
      const title = normalizeText(item.title);
      const score = title === term ? 5
        : title.startsWith(term) ? 4
          : ` ${title}`.includes(` ${term}`) ? 3
            : title.includes(term) ? 2
              : term.split(" ").every((word) => title.includes(word)) ? 1 : 0;
      return { item, index, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.item);
}

export function mergeSearch(local, remote, query, limit = 14) {
  const known = new Map(local.map((item) => [mediaKey(item), item]));
  const merged = uniqueMedia([...remote.map((item) => ({ ...item, ...known.get(mediaKey(item)) })), ...local]);
  const ranked = rankMedia(merged, query);
  const rankedKeys = new Set(ranked.map(mediaKey));
  return [...ranked, ...merged.filter((item) => !rankedKeys.has(mediaKey(item)))].slice(0, limit);
}

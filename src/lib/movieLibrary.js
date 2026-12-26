import { useCallback, useState } from "react";
import { mediaKey } from "@/lib/movieCatalog";

const WATCHLIST_KEY = "afilm-watchlist-v1";
const RECENT_KEY = "afilm-recent-searches-v1";

function read(key) {
  try {
    const value = JSON.parse(window.localStorage.getItem(key));
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function write(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The list still works until the page is closed.
  }
}

export function useWatchlist() {
  const [items, setItems] = useState(() => read(WATCHLIST_KEY));
  const has = useCallback((media) => items.some((item) => mediaKey(item) === mediaKey(media)), [items]);
  const toggle = useCallback((media) => {
    const saved = items.some((item) => mediaKey(item) === mediaKey(media));
    const { episodes, cast, trailers, progress, ...entry } = media;
    const next = saved ? items.filter((item) => mediaKey(item) !== mediaKey(media)) : [entry, ...items];
    write(WATCHLIST_KEY, next);
    setItems(next);
    return !saved;
  }, [items]);
  return { items, has, toggle };
}

// Letterboxd's own importer (letterboxd.com/import) reads these columns.
export function letterboxdCsv(items) {
  const cell = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const films = items.filter((item) => item.mediaType === "movie" && /^tt\d+$/.test(String(item.id)));
  return ["imdbID,Title,Year", ...films.map((item) => [item.id, cell(item.title), item.year || ""].join(","))].join("\n");
}

export function loadRecentSearches() {
  return read(RECENT_KEY).filter((item) => typeof item === "string");
}

export function saveRecentSearch(term) {
  const value = term.trim();
  if (value.length < 2) return loadRecentSearches();
  const next = [value, ...loadRecentSearches().filter((item) => item.toLowerCase() !== value.toLowerCase())].slice(0, 6);
  write(RECENT_KEY, next);
  return next;
}

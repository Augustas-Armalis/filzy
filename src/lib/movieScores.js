import { useEffect, useSyncExternalStore } from "react";

// Tomatometer and Metascore come from Wikidata, which needs no key and allows
// cross-origin requests. It also names each title's page on both sites. It has few
// scores for series, so a missing one still carries its page.
const ENDPOINT = "https://query.wikidata.org/sparql";
const STORAGE_KEY = "afilm-scores-v4";
const ROTTEN_TOMATOES = "Q105584";
const METACRITIC = "Q150248";
const TOMATOMETER = "Q108403393";
const NONE = Object.freeze({ tomatometer: null, metascore: null });
const DAY = 86_400_000;
const BATCH_SIZE = 60;

const scores = new Map();
const queue = new Set();
const listeners = new Set();
let version = 0;
let timer = 0;
let hydrated = false;

function hydrate() {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY)) || {};
    const now = Date.now();
    for (const [id, [score, savedAt]] of Object.entries(saved)) {
      if (score && now - savedAt < (score.tomatometer == null && score.metascore == null ? 2 : 7) * DAY) scores.set(id, [score, savedAt]);
    }
  } catch {
    // A damaged cache is rebuilt from the network.
  }
}

function persist() {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries([...scores].slice(-1500))));
  } catch {
    // Scores still work for this visit.
  }
}

export function parseScores(bindings = []) {
  const found = new Map();
  for (const row of bindings) {
    const id = row.imdb?.value;
    const value = String(row.score?.value || "");
    const site = String(row.site?.value || "");
    const method = String(row.method?.value || "");
    const entry = found.get(id) || { ...NONE };
    if (!site) {
      // This row only names the title's pages.
    } else if (site.endsWith(ROTTEN_TOMATOES)) {
      const match = value.match(/^(\d{1,3})\s?%$/);
      if (!match || (method && !method.endsWith(TOMATOMETER)) || Number(match[1]) > 100) continue;
      if (entry.tomatometer == null || method) entry.tomatometer = Number(match[1]);
    } else if (site.endsWith(METACRITIC)) {
      // Metacritic's reader score is out of 10, so "/100" is always the critics.
      const match = value.match(/^(\d{1,3})\s?\/\s?100$/);
      if (!match || Number(match[1]) > 100) continue;
      entry.metascore = Number(match[1]);
    } else continue;
    const tomatoes = String(row.tomatoes?.value || "");
    const critic = String(row.critic?.value || "");
    if (/^(?:m|tv)\/[\w-]+$/.test(tomatoes)) entry.tomatoesPage ||= `https://www.rottentomatoes.com/${tomatoes}`;
    if (/^(?:movie|tv)\/[\w!-]+$/.test(critic)) entry.metacriticPage ||= `https://www.metacritic.com/${critic}/`;
    found.set(id, entry);
  }
  return found;
}

async function ask(query) {
  const response = await fetch(`${ENDPOINT}?${new URLSearchParams({ query, format: "json" })}`);
  if (!response.ok) throw new Error("Scores are unavailable right now.");
  return (await response.json()).results?.bindings || [];
}

export async function fetchScores(ids) {
  const values = ids.map((id) => `"${id}"`).join(" ");
  const query = `SELECT ?imdb ?score ?site ?method ?tomatoes ?critic WHERE { VALUES ?imdb { ${values} } `
    + `VALUES ?site { wd:${ROTTEN_TOMATOES} wd:${METACRITIC} } `
    + "?film wdt:P345 ?imdb; p:P444 ?review. ?review ps:P444 ?score; pq:P447 ?site. OPTIONAL { ?review pq:P459 ?method } }";
  const pages = `SELECT ?imdb ?tomatoes ?critic WHERE { VALUES ?imdb { ${values} } ?film wdt:P345 ?imdb. `
    + "OPTIONAL { ?film wdt:P1258 ?tomatoes } OPTIONAL { ?film wdt:P1712 ?critic } }";
  // One query for both takes far longer than two small ones.
  const [rows, links] = await Promise.all([ask(query), ask(pages).catch(() => [])]);
  return parseScores([...rows, ...links]);
}

async function flush() {
  timer = 0;
  const ids = [...queue].slice(0, BATCH_SIZE);
  ids.forEach((id) => queue.delete(id));
  if (queue.size) timer = window.setTimeout(flush, 400);
  if (!ids.length) return;
  try {
    const found = await fetchScores(ids);
    const now = Date.now();
    ids.forEach((id) => scores.set(id, [{ ...NONE, ...found.get(id), known: true }, now]));
    persist();
  } catch {
    // Mark as asked for this visit only, so a failure is retried next time.
    ids.forEach((id) => scores.set(id, [NONE, 0]));
  }
  version += 1;
  listeners.forEach((listener) => listener());
}

export function requestScore(id) {
  hydrate();
  if (!/^tt\d+$/.test(String(id || "")) || scores.has(id) || queue.has(id)) return;
  queue.add(id);
  if (!timer) timer = window.setTimeout(flush, 80);
}

export function getScores(id) {
  hydrate();
  return scores.get(id)?.[0] ?? NONE;
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useScores(id) {
  useEffect(() => requestScore(id), [id]);
  return useSyncExternalStore(subscribe, () => getScores(id), () => NONE);
}

export function useScoresVersion() {
  return useSyncExternalStore(subscribe, () => version, () => 0);
}

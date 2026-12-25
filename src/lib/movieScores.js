import { useEffect, useSyncExternalStore } from "react";

// Tomatometer scores come from Wikidata, which needs no key and allows
// cross-origin requests. Titles without a published score simply show none.
const ENDPOINT = "https://query.wikidata.org/sparql";
const STORAGE_KEY = "afilm-tomatometer-v1";
const TOMATOMETER = "Q108403393";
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
      if (now - savedAt < (score == null ? 2 : 7) * DAY) scores.set(id, [score, savedAt]);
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

export function parseTomatometer(bindings = []) {
  const found = new Map();
  for (const row of bindings) {
    const match = String(row.score?.value || "").match(/^(\d{1,3})\s?%$/);
    const method = String(row.method?.value || "");
    if (!match || (method && !method.endsWith(TOMATOMETER)) || Number(match[1]) > 100) continue;
    if (!found.has(row.imdb.value) || method) found.set(row.imdb.value, Number(match[1]));
  }
  return found;
}

export async function fetchTomatometer(ids) {
  const query = `SELECT ?imdb ?score ?method WHERE { VALUES ?imdb { ${ids.map((id) => `"${id}"`).join(" ")} } `
    + "?film wdt:P345 ?imdb; p:P444 ?review. ?review ps:P444 ?score; pq:P447 wd:Q105584. OPTIONAL { ?review pq:P459 ?method } }";
  const response = await fetch(`${ENDPOINT}?${new URLSearchParams({ query, format: "json" })}`);
  if (!response.ok) throw new Error("Scores are unavailable right now.");
  return parseTomatometer((await response.json()).results?.bindings);
}

async function flush() {
  timer = 0;
  const ids = [...queue].slice(0, BATCH_SIZE);
  ids.forEach((id) => queue.delete(id));
  if (queue.size) timer = window.setTimeout(flush, 400);
  if (!ids.length) return;
  try {
    const found = await fetchTomatometer(ids);
    const now = Date.now();
    ids.forEach((id) => scores.set(id, [found.get(id) ?? null, now]));
    persist();
  } catch {
    // Mark as asked for this visit only, so a failure is retried next time.
    ids.forEach((id) => scores.set(id, [null, 0]));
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

export function getScore(id) {
  hydrate();
  return scores.get(id)?.[0] ?? null;
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useTomatometer(id) {
  useEffect(() => requestScore(id), [id]);
  return useSyncExternalStore(subscribe, () => getScore(id), () => null);
}

export function useScoresVersion() {
  return useSyncExternalStore(subscribe, () => version, () => 0);
}

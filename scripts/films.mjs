/*
  Lists the films and series that get their own page, so a shared link shows
  that title's name and picture. The saved list keeps old links working; every
  build also adds whatever is newest and most popular that day.

  Refresh the saved list with: node scripts/films.mjs
*/
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const FILE = fileURLToPath(new URL("../src/content/films.json", import.meta.url));
const CATALOGUE = "https://v3-cinemeta.strem.io/catalog";
const PAGE = 50;

async function page(path) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(`${CATALOGUE}/${path}.json`, { signal: AbortSignal.timeout(9000) });
      if (response.ok) return (await response.json()).metas || [];
    } catch { /* Try once more, then do without this page. */ }
  }
  return [];
}

// One short row per title: id, type, name, year, score, genres.
function row(meta) {
  const id = meta.imdb_id || meta.id;
  if (!/^tt\d{5,10}$/.test(id || "") || !meta.name) return null;
  const year = String(meta.releaseInfo || meta.year || "").match(/\d{4}/)?.[0] || "";
  const score = Number(meta.imdbRating) > 0 ? Number(meta.imdbRating).toFixed(1) : "";
  return [id, meta.type === "series" ? "tv" : "movie", String(meta.name).trim(), year, score, (meta.genres || meta.genre || []).slice(0, 2).join(", ")];
}

export async function fetchFilms({ movies, series }) {
  const year = new Date().getFullYear();
  const top = (type, count) => Array.from({ length: count }, (_, index) => `${type}/top${index ? `/skip=${index * PAGE}` : ""}`);
  const paths = [...top("movie", movies), ...top("series", series), ...[0, 50, 100].map((skip) => `movie/year/genre=${year}${skip ? `&skip=${skip}` : ""}`)];
  const found = [];
  await Promise.all(Array.from({ length: 10 }, async () => {
    while (paths.length) found.push(...(await page(paths.shift())).map(row).filter(Boolean));
  }));
  return found;
}

const merge = (...lists) => [...new Map(lists.flat().map((film) => [film[0], film])).values()];

export async function loadFilms() {
  const saved = JSON.parse(await readFile(FILE, "utf8"));
  return merge(saved, await fetchFilms({ movies: 4, series: 4 }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const saved = await readFile(FILE, "utf8").then(JSON.parse, () => []);
  const films = merge(saved, await fetchFilms({ movies: 100, series: 50 })).sort((a, b) => a[0].localeCompare(b[0]));
  await writeFile(FILE, `[\n${films.map((film) => JSON.stringify(film)).join(",\n")}\n]\n`);
  console.log(`${films.length} titles saved`);
}

import { afterEach, describe, expect, it, vi } from "vitest";
import { backdropUrl, fetchFeed, isReleased, mergeSearch, newReleases, posterUrl, rankMedia } from "@/lib/movieCatalog";
import { letterboxdCsv } from "@/lib/movieLibrary";
import { parseScores } from "@/lib/movieScores";

const now = Date.parse("2026-12-26T12:00:00Z");
const film = (id, title, extra = {}) => ({ id, title, mediaType: "movie", image: "poster", rating: "7.0", year: 2026, genres: [], ...extra });

afterEach(() => vi.unstubAllGlobals());

describe("film catalog", () => {
  it("knows which titles are out", () => {
    expect(isReleased(film("a", "Out", { released: "2026-12-18T00:00:00Z" }), now)).toBe(true);
    expect(isReleased(film("b", "Soon", { released: "2027-03-01T00:00:00Z" }), now)).toBe(false);
    expect(isReleased(film("c", "Announced", { rating: "" }), now)).toBe(false);
    expect(isReleased(film("d", "Older", { rating: "", year: 2019 }), now)).toBe(true);
  });

  it("orders new releases by date and drops unrated, old and upcoming ones", () => {
    const list = newReleases([
      film("a", "October", { released: "2026-10-02T00:00:00Z" }),
      film("b", "December", { released: "2026-12-18T00:00:00Z" }),
      film("c", "Unrated", { released: "2026-12-20T00:00:00Z", rating: "" }),
      film("d", "Spring", { released: "2026-03-01T00:00:00Z" }),
      film("e", "Next year", { released: "2027-01-10T00:00:00Z" }),
      film("b", "December", { released: "2026-12-18T00:00:00Z" }),
    ], { now });
    expect(list.map((item) => item.title)).toEqual(["December", "October"]);
  });

  it("ranks local matches and keeps their scores when results arrive", () => {
    const local = [film("a", "Dune: Part Two", { rating: "8.4" }), film("b", "Dune", { rating: "8.0" }), film("c", "Amélie")];
    expect(rankMedia(local, "dune").map((item) => item.title)).toEqual(["Dune", "Dune: Part Two"]);
    expect(rankMedia(local, "amelie")).toHaveLength(1);
    const merged = mergeSearch(rankMedia(local, "dune"), [film("b", "Dune", { rating: "" }), film("z", "Planet Dune", { rating: "" })], "dune");
    expect(merged.map((item) => item.title)).toEqual(["Dune", "Dune: Part Two", "Planet Dune"]);
    expect(merged[0].rating).toBe("8.0");
  });

  it("applies genre and year together", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ metas: [
      { id: "tt0000001", type: "movie", name: "Horror film", year: "2024", genres: ["Horror"], imdbRating: "7" },
      { id: "tt0000002", type: "movie", name: "Drama film", year: "2024", genres: ["Drama"], imdbRating: "7" },
    ] }) });
    vi.stubGlobal("fetch", fetchMock);
    const { items, hasMore } = await fetchFeed({ view: "movie", genre: "Horror", year: "2024" });
    expect(items.map((item) => item.title)).toEqual(["Horror film"]);
    expect(hasMore).toBe(false);
    expect(fetchMock.mock.calls[0][0]).toContain("/catalog/movie/year/genre=2024.json");
  });

  it("keeps loading after a page that arrives one title short, and ranks top rated", async () => {
    const metas = Array.from({ length: 49 }, (_, index) => ({ id: `tt100${index}`, type: "movie", name: `Film ${index}`, year: "2001", imdbRating: String(5 + index / 12) }));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ metas }) }));
    const { items, hasMore } = await fetchFeed({ view: "movie", sort: "rated", genre: "War" });
    expect(hasMore).toBe(true);
    expect(items).toHaveLength(0);
    const all = await fetchFeed({ view: "movie", sort: "rated" });
    expect(all.items[0].title).toBe("Film 48");
    expect(all.items.every((item) => Number(item.rating) >= 7.5)).toBe(true);
  });

  it("picks image sizes without touching other hosts", () => {
    expect(posterUrl("https://images.metahub.space/poster/small/tt1/img", "medium")).toBe("https://images.metahub.space/poster/medium/tt1/img");
    expect(backdropUrl("https://images.metahub.space/background/medium/tt1/img")).toBe("https://images.metahub.space/background/small/tt1/img");
    expect(posterUrl("https://m.media-amazon.com/a.jpg", "medium")).toBe("https://m.media-amazon.com/a.jpg");
  });

  it("exports only films for Letterboxd and escapes titles", () => {
    expect(letterboxdCsv([
      { id: "tt1", mediaType: "movie", title: 'The "Big", One', year: 2020 }, { id: "tt2", mediaType: "tv", title: "Show" }, { id: "tt3", mediaType: "movie", title: "Bare" },
    ])).toBe('imdbID,Title,Year\ntt1,"The ""Big"", One",2020\ntt3,"Bare",');
  });

  it("reads the Tomatometer and Metascore and ignores averages and other methods", () => {
    const row = (imdb, score, method, site = "Q105584") => ({ imdb: { value: imdb }, score: { value: score }, site: { value: `http://www.wikidata.org/entity/${site}` }, ...(method ? { method: { value: `http://www.wikidata.org/entity/${method}` } } : {}) });
    const found = parseScores([
      row("tt1", "8.1/10", "Q108403540"), row("tt1", "87%", "Q108403393"), row("tt2", "55%"), row("tt3", "91%", "Q999"),
      row("tt1", "74/100", "", "Q150248"), row("tt4", "40/100", "", "Q150248"), row("tt4", "7.1/10", "", "Q150248"), row("tt5", "9/10", "", "Q37312"),
    ]);
    expect([...found]).toEqual([
      ["tt1", { tomatometer: 87, metascore: 74 }], ["tt2", { tomatometer: 55, metascore: null }], ["tt4", { tomatometer: null, metascore: 40 }],
    ]);
  });

  it("links each score to that title's own page", () => {
    const row = (site, score, extra) => ({ imdb: { value: "tt1" }, score: { value: score }, site: { value: `http://www.wikidata.org/entity/${site}` }, tomatoes: { value: "m/dune_2021" }, critic: { value: "movie/dune-part-one" }, ...extra });
    expect(parseScores([row("Q105584", "83%"), row("Q150248", "74/100")]).get("tt1")).toEqual({
      tomatometer: 83, metascore: 74,
      tomatoesPage: "https://www.rottentomatoes.com/m/dune_2021",
      metacriticPage: "https://www.metacritic.com/movie/dune-part-one/",
    });
    // A series often has a page but no score.
    expect(parseScores([{ imdb: { value: "tt2" }, tomatoes: { value: "tv/dark" } }]).get("tt2")).toEqual({ tomatometer: null, metascore: null, tomatoesPage: "https://www.rottentomatoes.com/tv/dark" });
    const odd = parseScores([row("Q105584", "83%", { tomatoes: { value: "javascript:alert(1)" }, critic: {} })]).get("tt1");
    expect(odd.tomatoesPage).toBeUndefined();
  });
});

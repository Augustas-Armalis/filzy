import { describe as suite, expect, it } from "vitest";
import { describe, isTitleId } from "./preview.js";

const at = { origin: "https://filzy.site", id: "tt18270542", type: "movie" };

suite("share previews", () => {
  it("accepts only IMDb title ids", () => {
    expect(["tt18270542", "tt0111161"].every(isTitleId)).toBe(true);
    expect([null, "", "123", "tt1/../x", 'tt12345"><script>'].some(isTitleId)).toBe(false);
  });

  it("describes a film", () => {
    const preview = describe({ name: "Ray Gunn", year: "2026", runtime: "120 min", imdbRating: "7.5", genre: ["Animation", "Action", "Adventure"], description: "A private eye." }, at);
    expect(preview.title).toBe("Ray Gunn (2026) | AFilm");
    expect(preview.url).toBe("https://filzy.site/movie/?id=tt18270542&type=movie");
    expect(preview.meta['property="og:image"']).toBe("https://filzy.site/movie/og/tt18270542.jpg");
    expect(preview.meta['property="og:description"']).toBe("★ 7.5 IMDb · 120 min · Animation, Action\nA private eye.");
  });

  it("names the shared episode and falls back to the series", () => {
    const show = { name: "Show", releaseInfo: "2020-2024", videos: [{ season: 2, episode: 3, name: "The One", overview: "It happens." }] };
    const shared = { ...at, type: "tv", season: "2" };
    expect(describe(show, { ...shared, episode: "3" }).meta['property="og:title"']).toBe("Show, S2 E3");
    expect(describe(show, { ...shared, episode: "3" }).meta['name="description"']).toBe("The One · Series · It happens.");
    expect(describe(show, { ...shared, episode: "99" }).title).toBe("Show (2020) | AFilm");
  });

  it("shortens long stories on a word", () => {
    const text = describe({ name: "Long", description: "word ".repeat(100) }, at).meta['name="description"'];
    expect(text.length).toBeLessThanOrEqual(191);
    expect(text.endsWith("word…")).toBe(true);
  });
});

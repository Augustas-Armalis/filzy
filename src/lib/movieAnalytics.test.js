import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { countPlay, countVisit, setWatching, startPresence } from "@/lib/movieAnalytics";

const API = "https://counts.example";
const box = () => { const kept = new Map(); return { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: (key) => kept.delete(key) }; };

describe("AFilm counters", () => {
  let sent;
  beforeEach(() => {
    sent = vi.fn(async () => ({ ok: true }));
    vi.stubGlobal("fetch", sent);
    vi.stubGlobal("window", { localStorage: box(), sessionStorage: box(), location: { hostname: "filzy.site" }, setTimeout: (...all) => setTimeout(...all), clearTimeout: (id) => clearTimeout(id), setInterval: (...all) => setInterval(...all), clearInterval: (id) => clearInterval(id), addEventListener() {}, removeEventListener() {} });
    vi.stubGlobal("document", { referrer: "https://www.google.com/search?q=secret", hidden: false, addEventListener() {}, removeEventListener() {} });
  });
  afterEach(() => vi.unstubAllGlobals());
  const bodies = () => sent.mock.calls.map(([, { body }]) => JSON.parse(body));

  it("counts a visit once and forgets the old visitor ID", async () => {
    window.localStorage.setItem("afilm-analytics-visitor-v1", "v_1");
    await countVisit(API);
    await countVisit(API);
    expect(bodies()).toEqual([{ count: "visit", first: true, today: false, from: "google.com" }]);
    expect(window.localStorage.getItem("afilm-analytics-visitor-v1")).toBeNull();
  });
  it("counts a person once a day without knowing them", async () => {
    await countVisit(API);
    window.sessionStorage.removeItem("afilm-visit-counted");
    await countVisit(API);
    expect(bodies()[1]).toMatchObject({ first: false, today: true });
  });
  it("says someone is here, what plays, and when they leave", async () => {
    vi.useFakeTimers();
    const stop = startPresence(API);
    setWatching({ id: "tt1", title: "Example", mediaType: "movie" }, true);
    await vi.advanceTimersByTimeAsync(31_000);
    stop();
    const all = bodies();
    expect(all.map(({ count }) => count)).toEqual(["here", "here", "gone"]);
    expect(all[0]).toEqual({ count: "here", tag: expect.stringMatching(/^[a-f0-9]{24}$/), film: { type: "movie", id: "tt1", title: "Example" }, playing: true });
    vi.useRealTimers();
  });
  it("sends the film and nothing about who plays it", async () => {
    const film = { id: "tt1", title: "Example", mediaType: "movie", progress: { watched: 40 } };
    await countPlay(film, API);
    await countPlay(film, API);
    expect(bodies()).toEqual([{ count: "play", media: { type: "movie", id: "tt1", title: "Example" } }]);
    expect(sent.mock.calls[0][1]).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer" });
  });
  it("counts every episode of a series", async () => {
    await countPlay({ id: "tt2", title: "Series", mediaType: "tv", season: 1, episode: 1 }, API);
    await countPlay({ id: "tt2", title: "Series", mediaType: "tv", season: 1, episode: 2 }, API);
    expect(sent).toHaveBeenCalledTimes(2);
  });
});

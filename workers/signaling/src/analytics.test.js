// @vitest-environment node
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import worker, { AFilmAnalytics } from "./index.js";

const TOKEN = "t".repeat(32);
const API = "https://worker.example/afilm/analytics";

function setup(before) {
  const db = new DatabaseSync(":memory:");
  before?.(db);
  let alarm = 1;
  const storage = {
    sql: { exec: (query, ...values) => db.prepare(query).all(...values).map((row) => ({ ...row })) },
    deleteAlarm: async () => { alarm = null; },
  };
  const room = new AFilmAnalytics({ storage, blockConcurrencyWhile: (work) => work() }, {});
  const env = { AFILM_ADMIN_TOKEN: TOKEN, AFILM_ANALYTICS: { idFromName: (name) => name, get: () => room } };
  const send = (body, { agent = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7)", country = "LT" } = {}) => {
    const request = new Request(`${API}/collect`, { method: "POST", body: JSON.stringify(body), headers: { origin: "https://filzy.site", "cf-connecting-ip": "203.0.113.9", "user-agent": agent } });
    Object.defineProperty(request, "cf", { value: { country, city: "Secret City" } });
    return worker.fetch(request, env);
  };
  const read = (path = "summary", token = TOKEN) => worker.fetch(new Request(`${API}/${path}`, { headers: { authorization: `Bearer ${token}` } }), env);
  const all = () => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(({ name }) => JSON.stringify(db.prepare(`SELECT * FROM ${name}`).all())).join();
  return { room, send, read, all, alarm: () => alarm };
}

const oldTables = (db) => {
  db.exec("CREATE TABLE sessions (session_id TEXT, visitor_id TEXT, started_at INTEGER, last_seen INTEGER, ip TEXT)");
  db.exec("CREATE TABLE events (session_id TEXT, event_type TEXT, occurred_at INTEGER, media_id TEXT, media_type TEXT, title TEXT, season INTEGER, episode INTEGER)");
  const now = Date.now();
  const old = now - 40 * 86_400_000;
  db.exec(`INSERT INTO sessions VALUES ('s_1', 'v_1', ${now}, ${now}, '198.51.100.7'), ('s_2', 'v_2', ${old}, ${old}, '198.51.100.8')`);
  for (const [session, type, time] of [["s_1", "player_play", now], ["s_1", "player_play", now], ["s_1", "media_open", now], ["s_2", "player_play", old]]) db.exec(`INSERT INTO events VALUES ('${session}', '${type}', ${time}, 'tt1', 'movie', 'Example', NULL, NULL)`);
};

const film = { type: "movie", id: "tt1", title: "Example" };
const tag = (n) => String(n).repeat(24).slice(0, 24);

describe("AFilm counters in the worker", () => {
  it("adds up visits, people, films, places and devices", async () => {
    const { send, read, all } = setup();
    await send({ count: "visit", first: true, today: false, from: "google.com" });
    await send({ count: "visit", first: false, today: true, from: "" }, { country: "DE", agent: "Mozilla/5.0 (Macintosh)" });
    await send({ count: "visit", first: false, today: false, from: "<script>" }, { country: "DE", agent: "Mozilla/5.0 (Macintosh)" });
    for (let i = 0; i < 3; i += 1) await send({ count: "play", media: film });
    await send({ count: "play", media: { type: "tv", id: "tt2", title: "Series" } });
    const data = await (await read()).json();
    expect(data).toMatchObject({ visits: 3, plays: 4, fresh: 1, returning: 1 });
    expect(data.countries).toEqual([{ name: "DE", count: 2 }, { name: "LT", count: 1 }]);
    expect(data.devices).toEqual([{ name: "Mac", count: 2 }, { name: "iPhone", count: 1 }]);
    expect(data.sources).toEqual([{ name: "Direct", count: 2 }, { name: "google.com", count: 1 }]);
    expect(data.films.map(({ title, count }) => [title, count])).toEqual([["Example", 3], ["Series", 1]]);
    expect(data.days).toHaveLength(30);
    expect(data.days.at(-1)).toMatchObject({ people: 2, visits: 3, plays: 4 });
    expect(all()).not.toMatch(/203\.0\.113|Mozilla|Secret City/);
  });
  it("knows how many are here now, in memory only", async () => {
    vi.useFakeTimers({ now: Date.now() });
    const { send, read, all } = setup();
    await send({ count: "here", tag: tag("a"), film, playing: true });
    await send({ count: "here", tag: tag("b"), film: null, playing: false }, { country: "DE" });
    expect((await (await read()).json()).live).toEqual({ here: 2, watching: 1, films: [{ ...film, count: 1 }], countries: [{ name: "LT", count: 1 }, { name: "DE", count: 1 }] });
    vi.advanceTimersByTime(30_000);
    await send({ count: "here", tag: tag("a"), film, playing: true });
    await send({ count: "gone", tag: tag("b") });
    const data = await (await read()).json();
    expect([data.live.here, data.seconds]).toEqual([1, 30]);
    expect(all()).not.toMatch(new RegExp(tag("a")));
    vi.advanceTimersByTime(80_000);
    expect((await (await read()).json()).live.here).toBe(0);
    vi.useRealTimers();
  });
  it("narrows everything to the chosen days", async () => {
    const { read } = setup(oldTables);
    expect((await (await read("summary?span=today")).json())).toMatchObject({ span: "today", visits: 1, plays: 1 });
    expect((await (await read("summary?span=nonsense")).json())).toMatchObject({ span: "all", visits: 2, plays: 2 });
  });
  it("leaves out robots and what older pages still send", async () => {
    const { send, read, all } = setup();
    await send({ count: "visit" }, { agent: "Googlebot/2.1" });
    expect((await send({ eventType: "player_play", visitorId: "v_abc", sessionId: "s_abc", client: { userAgent: "x" } })).status).toBe(202);
    expect((await (await read()).json()).visits).toBe(0);
    expect(all()).not.toContain("v_abc");
  });
  it("needs the token, and has no way to look at one visitor", async () => {
    const { read } = setup(oldTables);
    expect((await read("summary", "wrong")).status).toBe(401);
    expect((await read("session/s_1")).status).toBe(404);
    expect(await (await read()).text()).not.toMatch(/s_1|v_1|198\.51/);
  });
  it("carries old totals over once and deletes the old visitors", async () => {
    const { room, read, all, alarm } = setup(oldTables);
    room.carryOver();
    expect(await (await read()).json()).toMatchObject({ plays: 2, visits: 2 });
    expect(room.hasVisitors()).toBe(false);
    expect(all()).not.toMatch(/198\.51|s_1|v_1/);
    expect(alarm()).toBeNull();
  });
});

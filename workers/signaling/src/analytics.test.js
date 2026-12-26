// @vitest-environment node
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import worker, { AFilmAnalytics } from "./index.js";

const TOKEN = "t".repeat(32);
const API = "https://worker.example/afilm/analytics";

function setup(before) {
  const db = new DatabaseSync(":memory:");
  before?.(db);
  let alarm = null;
  const storage = {
    sql: { exec: (query, ...values) => db.prepare(query).all(...values).map((row) => ({ ...row })) },
    getAlarm: async () => alarm,
    setAlarm: async (time) => { alarm = time; },
  };
  const room = new AFilmAnalytics({ storage, blockConcurrencyWhile: (work) => work() }, {});
  const env = { AFILM_ADMIN_TOKEN: TOKEN, AFILM_ANALYTICS: { idFromName: (name) => name, get: () => room } };
  const send = (body) => worker.fetch(new Request(`${API}/collect`, { method: "POST", body: JSON.stringify(body), headers: { origin: "https://filzy.site", "cf-connecting-ip": "203.0.113.9", "user-agent": "Secret Browser" } }), env);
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

describe("AFilm counters in the worker", () => {
  it("counts visits and plays and keeps nothing about the visitor", async () => {
    const { send, read, all } = setup();
    await send({ count: "visit" });
    for (let i = 0; i < 3; i += 1) await send({ count: "play", media: { type: "movie", id: "tt1", title: "Example" } });
    await send({ count: "play", media: { type: "tv", id: "tt2", title: "Series" } });
    const data = await (await read()).json();
    expect(data.visits).toEqual({ total: 1, today: 1, week: 1, month: 1 });
    expect(data.plays.total).toBe(4);
    expect(data.titles.map(({ title, plays }) => [title, plays])).toEqual([["Example", 3], ["Series", 1]]);
    expect(data.days).toHaveLength(30);
    expect(data.days.at(-1)).toMatchObject({ plays: 4, visits: 1 });
    expect(all()).not.toMatch(/203\.0\.113|Secret Browser/);
  });
  it("drops what older pages still send", async () => {
    const { send, all } = setup();
    expect((await send({ eventType: "player_play", visitorId: "v_abc", sessionId: "s_abc", client: { userAgent: "x" } })).status).toBe(202);
    expect(all()).not.toContain("v_abc");
  });
  it("needs the token, and has no way to look at one visitor", async () => {
    const { read } = setup(oldTables);
    expect((await read("summary", "wrong")).status).toBe(401);
    expect((await read("session/s_1")).status).toBe(404);
    expect(await (await read()).text()).not.toMatch(/s_1|v_1|198\.51/);
  });
  it("carries old totals over once and lets the old rows run out", async () => {
    const { room, read, all, alarm } = setup(oldTables);
    room.carryOver();
    const { plays, visits } = await (await read()).json();
    expect([plays.total, plays.today, visits.total, visits.today]).toEqual([2, 1, 2, 1]);
    expect(alarm()).toBeGreaterThan(Date.now());
    await room.alarm();
    expect(all()).not.toContain("198.51.100.8");
    expect(all()).toContain("198.51.100.7");
  });
});

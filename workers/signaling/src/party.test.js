import { beforeEach, describe, expect, it, vi } from "vitest";
import { AFilmParty, codeOf, hallOf, PARTY_MAX } from "./party.js";

const KEY = "the-hosts-own-key";
const makeRoom = async () => {
  const sockets = [];
  const kept = new Map();
  const code = await codeOf(KEY);
  vi.stubGlobal("WebSocketRequestResponsePair", class {});
  vi.stubGlobal("WebSocketPair", class {
    constructor() {
      const server = { readyState: 1, got: [], note: null, send(text) { this.got.push(JSON.parse(text)); }, close() { this.readyState = 3; }, serializeAttachment(value) { this.note = structuredClone(value); }, deserializeAttachment() { return structuredClone(this.note); } };
      this[0] = {}; this[1] = server;
    }
  });
  vi.stubGlobal("Response", class { constructor(body, init) { Object.assign(this, { body, ...init }); } });
  const storage = { get: async (name) => kept.get(name), put: async (name, value) => { kept.set(name, value); }, deleteAll: async () => { kept.clear(); } };
  const room = new AFilmParty({ storage, setWebSocketAutoResponse() {}, getWebSockets: () => sockets, acceptWebSocket: (ws) => sockets.push(ws) });
  const join = async (n, headers = { Upgrade: "websocket" }) => { const reply = await room.fetch({ url: `https://x/afilm/party/${code}?self=${String(n).padStart(24, "0")}`, headers: new Headers(headers) }); return { reply, ws: sockets.at(-1) }; };
  const send = (ws, message) => room.webSocketMessage(ws, JSON.stringify(message));
  const sit = (ws, seats, more = {}) => send(ws, { t: "sit", n: 1, name: "A", look: 5, hall: "vilnia", seats, ...more });
  return { room, sockets, kept, code, join, sit, send };
};

describe("a shared showing", () => {
  let party;
  beforeEach(async () => { party = await makeRoom(); });

  it("never puts two people in one seat", async () => {
    const [a, b, c] = [(await party.join(1)).ws, (await party.join(2)).ws, (await party.join(3)).ws];
    // All at once: the one with a key takes a moment longer to check.
    await Promise.all([party.sit(a, [[4, 10]], { key: KEY }), party.sit(b, [[4, 10], [4, 11]]), party.sit(c, [[4, 10], [4, 11]])]);
    const seats = [a, b, c].map((ws) => ws.note.seat).filter(Boolean).sort();
    expect(seats).toEqual([10, 11]);
    expect([a, b, c].filter((ws) => ws.got.at(-1).t === "taken")).toHaveLength(1);
    const left = [a, b, c].find((ws) => ws.got.at(-1).t === "taken");
    await party.sit(left, [[4, 10]], { hall: "palace" });
    expect(left.got.at(-1)).toMatchObject({ person: { hall: "palace", seat: 10 } });
  });
  it("lets only the host run the hall, and tells newcomers how it stands", async () => {
    const { ws: host } = await party.join(1); await party.sit(host, [[0, 1]], { key: KEY });
    const { ws: guest } = await party.join(2); await party.sit(guest, [[0, 2]]);
    await party.send(guest, { t: "hall", lights: 100 });
    expect(guest.got.some(({ t }) => t === "hall")).toBe(false);
    await party.send(host, { t: "hall", lights: 20, reel: 2, at: 12.5, cut: 3, wait: 10_000 });
    const { hall } = guest.got.at(-1);
    expect(hall).toMatchObject({ lights: 20, reel: 2, at: 12.5, cut: 3 });
    expect(hall.start - hall.when).toBe(10_000);
    const { ws: late } = await party.join(3);
    expect(late.got[0].hall).toMatchObject({ lights: 20, cut: 3 });
    // The film starts: nothing is left to count down to.
    await party.send(host, { t: "show", playing: true, at: 0 });
    expect(party.kept.get("hall").start).toBe(0);
  });
  it("keeps what the host did not touch, and ignores nonsense", () => {
    const old = hallOf(null, { lights: 40, cut: 2 }, 1000);
    expect(hallOf(old, { lights: 500, cut: "x", wait: -4, reel: 9 }, 2000)).toMatchObject({ lights: 40, cut: 2, start: 0, reel: 1 });
    expect(hallOf(old, { lights: null }, 2000).lights).toBeNull();
    expect(hallOf(old, { tape: 2, reel: 1, at: 0 }, 2000)).toMatchObject({ tape: 2, reel: 1, at: 0, since: 2000, lights: 40 });
    expect(hallOf({ ...old, tape: 1 }, { tape: "3" }, 2000).tape).toBe(1);
    expect(hallOf(hallOf(old, { wait: 5000 }, 1000), { wait: 0 }, 2000).start).toBe(0);
  });
  it("passes on what was thrown, and only things there are", async () => {
    const { ws: a } = await party.join(1); await party.sit(a, [[0, 1]]);
    const { ws: b } = await party.join(2); await party.sit(b, [[0, 2]]);
    await party.send(a, { t: "toss", y: 1, p: 0, at: [1, 2, 3], k: 2 });
    expect(b.got.at(-1)).toMatchObject({ t: "toss", at: [1, 2, 3], k: 2 });
    await party.send(a, { t: "toss", y: 1, p: 0, k: 7 });
    expect(b.got.at(-1).k).toBeUndefined();
  });
  it("tells newcomers who is here and the others who left", async () => {
    const { ws: a } = await party.join(1); await party.sit(a, [[0, 1]], { name: "  <b>Ona\u202e  K " });
    const { ws: b } = await party.join(2);
    expect(b.got[0].people).toEqual([{ id: expect.any(String), name: "bOna K", look: 5, host: false, hall: "vilnia", row: 0, seat: 1, mic: false }]);
    expect(JSON.stringify(b.got)).not.toContain("000000000001");
    await party.room.webSocketClose(a);
    expect(b.got.at(-1)).toEqual({ t: "bye", id: b.got[0].people[0].id });
  });
  it("keeps your place when the connection drops for a moment", async () => {
    const { ws: a } = await party.join(1); await party.sit(a, [[2, 3]]);
    const { ws: b } = await party.join(2);
    const id = a.got[0].you;
    const { ws: again } = await party.join(1);
    expect(again.got[0]).toMatchObject({ you: id, people: [] });
    await party.room.webSocketClose(a);
    expect(b.got.some(({ t }) => t === "bye")).toBe(false);
    await party.sit(b, [[2, 3], [2, 4]]);
    expect(b.got.at(-1).person.seat).toBe(4);
  });
  it("lets only the one with the key run the film", async () => {
    const [a, b] = [(await party.join(1)).ws, (await party.join(2)).ws];
    await party.sit(a, [[1, 1]], { key: KEY }); await party.sit(b, [[1, 2]], { key: "a guess" });
    expect([a.note.host, b.note.host]).toEqual([true, false]);
    await party.send(b, { t: "show", playing: true, at: 900 });
    expect(party.kept.size).toBe(0);
    await party.send(a, { t: "show", playing: true, at: 61.26 });
    expect(b.got.at(-1)).toMatchObject({ t: "show", show: { playing: true, at: 61.3 }, now: expect.any(Number) });
    const { ws: late } = await party.join(3);
    expect(late.got[0].show).toMatchObject({ playing: true, at: 61.3 });
    for (const ws of [a, b, late]) await party.room.webSocketClose(ws);
    expect(party.kept.size).toBe(0);
  });
  it("passes on heads and voice set-up, and keeps neither", async () => {
    const [a, b, c] = [(await party.join(1)).ws, (await party.join(2)).ws, (await party.join(3)).ws];
    await party.sit(a, [[1, 1]]); await party.sit(b, [[1, 2]]); await party.sit(c, [[1, 1]], { hall: "noir" });
    const before = [b.got.length, c.got.length];
    await party.send(a, { t: "look", y: 9, p: -0.333 });
    expect(b.got.at(-1)).toEqual({ t: "look", id: a.note.id, y: 3.2, p: -0.33 });
    await party.send(a, { t: "look", y: 1, p: 0, at: [-99, 4.126, 500] });
    expect(b.got.at(-1)).toEqual({ t: "look", id: a.note.id, y: 1, p: 0, at: [-60, 4.13, 120] });
    await party.send(a, { t: "look", y: 1, p: 0, at: [1, "x", 2] });
    expect(b.got.at(-1)).toEqual({ t: "look", id: a.note.id, y: 1, p: 0 });
    await party.send(a, { t: "toss", y: 0.5, p: 0.2, at: [1, 2, 3] });
    expect(b.got.at(-1)).toEqual({ t: "toss", id: a.note.id, y: 0.5, p: 0.2, at: [1, 2, 3] });
    expect(c.got.length).toBe(before[1]);
    await party.send(a, { t: "rtc", to: c.note.id, d: { sdp: "x" } });
    expect(c.got.at(-1)).toEqual({ t: "rtc", from: a.note.id, d: { sdp: "x" } });
    expect(b.got.length).toBe(before[0] + 4);
    await party.send(a, { t: "me", name: "A", look: 5, mic: true });
    expect(b.got.at(-1).person.mic).toBe(true);
    expect(JSON.stringify(a.note)).not.toMatch(/sdp|"y"/);
  });
  it("stops at its limit, and shrugs at nonsense", async () => {
    const { ws: a } = await party.join(0);
    for (const bad of ["{", "null", '{"t":"sit"}', JSON.stringify({ t: "sit", hall: "vilnia", seats: [[-1, 2], ["a", 1], null, [1, 0]] }), JSON.stringify({ t: "look", y: 1 }), JSON.stringify({ t: "show", playing: true, at: 1 }), "x".repeat(20_000)]) await party.room.webSocketMessage(a, bad);
    expect(a.note.row).toBeNull();
    for (let n = 1; n < PARTY_MAX; n += 1) await party.join(n);
    const { ws } = await party.join(999);
    expect(ws.got).toEqual([{ t: "full" }]);
    expect((await party.join(5, {})).reply.status).toBe(426);
  });
  it("ignores somebody who floods it", async () => {
    const { ws: a } = await party.join(1);
    for (let i = 0; i < 100; i += 1) await party.sit(a, [[1, 1 + (i % 9)]]);
    expect(a.got.length).toBe(41);
  });
});

/*
  One shared AFilm showing: who is here, which seat they took and where they
  look, so friends see each other in the theatre. It lives in the open
  connections. The only thing kept on the side is where the film is, and that
  goes when the last person leaves. A person is gone the moment their page closes.

    in   { t: "sit", n, name, look, key, hall, seats: [[row, seat], ...] }
         the seats somebody would like, best first. They get the first free one.
         { t: "me", name, look, mic }
         { t: "look", y, p, at }         where their head points, and where they
                                         are while they fly around the hall
         { t: "toss", y, p, at, k }      something thrown that way: popcorn, or k:
                                         1 a drink, 2 a slipper
         { t: "rtc", to, d }             setting up voice, passed on to one person
         { t: "show", playing, at }      the host only: play, pause, another spot
         { t: "hall", ... }              the host only: the lights, the trailer, the
                                         screen's shape and the countdown, see hallOf
    out  { t: "all", you, people, show, hall, now }   once, after connecting
         { t: "one", person, n }         somebody sat down, moved or changed
         { t: "look", id, y, p, at }, { t: "toss", id, y, p, at }
         { t: "rtc", from, d }, { t: "show", show, now }, { t: "hall", hall, now }
         { t: "bye", id }
         { t: "taken", n }               none of those seats is free
         { t: "full" }

  The room's code is made from a key that only the host's browser has, so the
  host proves itself by showing the key and nobody else can.
*/
export const PARTY_MAX = 200;
const OPEN = 1;
const HALLS = /^[a-z]{2,12}$/;
const LETTERS = "abcdefghijkmnpqrstuvwxyz23456789";
// Messages in ten seconds, and how long one may be.
const LIMITS = { look: [130, 240], toss: [36, 240], rtc: [500, 12_000], hall: [60, 240], other: [40, 4096] };
// The longest countdown a host can start.
const LONGEST = 3_600_000;

export async function codeOf(key) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`afilm-party:${key}`)));
  return Array.from(hash.slice(0, 10), (byte) => LETTERS[byte % 32]).join("");
}

const small = (value, most) => (Number.isInteger(value) && value >= 0 && value <= most ? value : null);
const angle = (value, most) => (Number.isFinite(value) ? Math.round(Math.max(-most, Math.min(most, value)) * 100) / 100 : 0);
// A place in a hall, in metres. No hall is bigger than this.
const within = (value, low, high) => Math.round(Math.max(low, Math.min(high, value)) * 100) / 100;
const placeOf = (value) => (Array.isArray(value) && value.length === 3 && value.every(Number.isFinite) ? [within(value[0], -60, 60), within(value[1], 0, 60), within(value[2], 0, 120)] : null);
// Control characters, and marks that flip or hide text, have no place in a name.
const cleanName = (value) => String(value || "").replace(/[\p{C}<>]/gu, "").replace(/\s+/g, " ").trim().slice(0, 18);
/*
  What the host has set for everyone. Only what is named changes, the rest stays.
    lights  0 to 100, or null for the hall's own lights
    reel    the trailer: 1 runs, 2 is paused, at second "at"
    tape    which of the film's trailers, as a number
    cut     which screen shape, as a number
    wait    start the film in so many milliseconds, 0 calls it off
*/
export function hallOf(old, message, now = Date.now()) {
  const next = { lights: null, reel: 1, at: 0, since: 0, cut: 0, tape: 0, start: 0, ...old, when: now };
  if (message.lights === null || small(message.lights, 100) != null) next.lights = message.lights;
  if (message.reel === 1 || message.reel === 2) { next.reel = message.reel; next.at = Number.isFinite(message.at) ? within(message.at, 0, 3600) : 0; next.since = now; }
  if (small(message.tape, 19) != null) next.tape = message.tape;
  if (small(message.cut, 9) != null) next.cut = message.cut;
  if (small(message.wait, LONGEST) != null) next.start = message.wait ? now + message.wait : 0;
  return next;
}
const say = (ws, message) => { try { ws.send(JSON.stringify(message)); } catch { /* It is closing. */ } };
const shown = ({ id, name, look, host, hall, row, seat, mic }) => ({ id, name, look, host: Boolean(host), hall, row, seat, mic: Boolean(mic) });

export class AFilmParty {
  constructor(ctx) {
    this.ctx = ctx;
    this.busy = new WeakMap();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  // Everybody still connected, with what they told us.
  guests() {
    return this.ctx.getWebSockets().filter((ws) => ws.readyState === OPEN).map((ws) => ({ ws, who: ws.deserializeAttachment() })).filter(({ who }) => who && !who.gone);
  }

  async fetch(request) {
    const url = new URL(request.url);
    const self = url.searchParams.get("self") || "";
    if (request.headers.get("Upgrade") !== "websocket" || !/^[a-f0-9]{24}$/.test(self)) return new Response("Expected a WebSocket.", { status: 426 });
    const [show, hall] = await Promise.all(["show", "hall"].map(async (key) => (await this.ctx.storage.get(key)) || null));
    const [client, server] = Object.values(new WebSocketPair());
    const guests = this.guests();
    // The same page again, after a lost connection: it keeps its place.
    const old = guests.find(({ who }) => who.self === self);
    this.ctx.acceptWebSocket(server);
    if (!old && guests.length >= PARTY_MAX) {
      server.serializeAttachment({ gone: true });
      say(server, { t: "full" });
      server.close(4001, "full");
      return new Response(null, { status: 101, webSocket: client });
    }
    const who = old ? old.who : { self, id: crypto.randomUUID().slice(0, 8), room: url.pathname.split("/").pop(), row: null };
    if (old) { old.ws.serializeAttachment({ gone: true }); try { old.ws.close(4000, "replaced"); } catch { /* Already gone. */ } }
    server.serializeAttachment(who);
    say(server, { t: "all", you: who.id, people: guests.filter(({ who: other }) => other.row != null && other.self !== self).map(({ who: other }) => shown(other)), show, hall, now: Date.now() });
    return new Response(null, { status: 101, webSocket: client });
  }

  tooMany(ws, kind) {
    const now = Date.now();
    let seen = this.busy.get(ws);
    if (!seen || now - seen.from > 10_000) { seen = { from: now }; this.busy.set(ws, seen); }
    seen[kind] = (seen[kind] || 0) + 1;
    return seen[kind] > LIMITS[kind][0];
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== "string" || raw.length > LIMITS.rtc[1]) return;
    let message;
    try { message = JSON.parse(raw); } catch { return; }
    const kind = LIMITS[message?.t] ? message.t : "other";
    if (!message || raw.length > LIMITS[kind][1] || this.tooMany(ws, kind)) return;
    // Checked before anything is read from the room: nothing may come in between
    // reading who sits where and writing it down.
    const proven = message.t === "sit" && typeof message.key === "string" && message.key.length <= 80 ? await codeOf(message.key) : "";
    const who = ws.deserializeAttachment();
    if (!who || who.gone) return;
    const guests = this.guests().filter((guest) => guest.ws !== ws);

    if (message.t === "look" || message.t === "toss") {
      if (who.row == null) return;
      const note = { t: message.t, id: who.id, y: angle(message.y, 3.2), p: angle(message.p, 1.6) };
      const at = placeOf(message.at);
      if (at) note.at = at;
      if (message.t === "toss" && small(message.k, 2)) note.k = message.k;
      for (const guest of guests) if (guest.who.hall === who.hall) say(guest.ws, note);
      return;
    }
    if (message.t === "rtc") {
      const to = guests.find((guest) => guest.who.id === message.to);
      if (to && who.row != null && message.d && typeof message.d === "object") say(to.ws, { t: "rtc", from: who.id, d: message.d });
      return;
    }
    if (message.t === "show") {
      if (!who.host || !Number.isFinite(message.at)) return;
      const show = { playing: message.playing === true, at: Math.max(0, Math.min(86_400, Math.round(message.at * 10) / 10)), when: Date.now() };
      await this.ctx.storage.put("show", show);
      // The film runs, so a countdown has done its work.
      const hall = await this.ctx.storage.get("hall");
      if (hall?.start) await this.ctx.storage.put("hall", { ...hall, start: 0 });
      for (const guest of this.guests()) say(guest.ws, { t: "show", show, now: Date.now() });
      return;
    }
    if (message.t === "hall") {
      if (!who.host) return;
      const hall = hallOf(await this.ctx.storage.get("hall"), message);
      await this.ctx.storage.put("hall", hall);
      for (const guest of this.guests()) say(guest.ws, { t: "hall", hall, now: Date.now() });
      return;
    }
    if (message.t !== "sit" && message.t !== "me") return;
    who.name = cleanName(message.name);
    who.look = small(message.look, 0xffffff) ?? 0;
    if (message.t === "sit") {
      if (!HALLS.test(message.hall || "") || !Array.isArray(message.seats)) return;
      const taken = new Set(guests.filter(({ who: other }) => other.hall === message.hall).map(({ who: other }) => `${other.row}:${other.seat}`));
      const free = message.seats.slice(0, 160).find((spot) => Array.isArray(spot) && small(spot[0], 40) != null && small(spot[1], 80) && !taken.has(`${spot[0]}:${spot[1]}`));
      if (!free) { say(ws, { t: "taken", n: message.n }); return; }
      [who.row, who.seat] = free;
      who.hall = message.hall;
      who.host = who.host || proven === who.room;
    } else {
      if (who.row == null) return;
      who.mic = message.mic === true;
    }
    ws.serializeAttachment(who);
    const person = shown(who);
    say(ws, { t: "one", person, n: small(message.n, 1e9) ?? 0 });
    for (const guest of guests) say(guest.ws, { t: "one", person });
  }

  webSocketClose(ws) { return this.leave(ws); }
  webSocketError(ws) { return this.leave(ws); }
  async leave(ws) {
    const who = ws.deserializeAttachment();
    try { ws.close(1000); } catch { /* Already closed. */ }
    if (!who || who.gone) return;
    ws.serializeAttachment({ gone: true });
    const rest = this.guests().filter((guest) => guest.ws !== ws);
    for (const guest of rest) say(guest.ws, { t: "bye", id: who.id });
    // Nobody left: forget where the film was.
    if (!rest.length) await this.ctx.storage.deleteAll();
  }
}

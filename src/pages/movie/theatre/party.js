import { MOVIE_ANALYTICS_API_DEFAULT, resolveMovieAnalyticsApi } from "@/lib/movieAnalytics";
import { clampSeat, rowZ, seatsPerRow, seatX } from "@/pages/movie/theatre/rooms";

/*
  Friends in the same showing. The link carries a random code, everybody with that
  code meets in one small room on the server (workers/signaling/src/party.js). It
  passes on a name, a look and a seat, and forgets them when the page closes.
*/
const ME_KEY = "afilm-me";
const HOST_KEY = "afilm-party-host";
const TAB_KEY = "afilm-party-tab";

const letters = "abcdefghijkmnpqrstuvwxyz23456789";
export const isCode = (code) => /^[a-z0-9]{10}$/.test(code || "");
// The code in the link is made from a key that stays in the host's browser. The
// server makes the same sum, so only that browser can start and stop the film.
export async function codeOf(key) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`afilm-party:${key}`)));
  return Array.from(hash.slice(0, 10), (byte) => letters[byte % 32]).join("");
}
export async function newParty() {
  const key = Array.from(crypto.getRandomValues(new Uint8Array(18)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return { code: await codeOf(key), key };
}
const hosted = () => { try { const kept = JSON.parse(window.localStorage.getItem(HOST_KEY)); return Array.isArray(kept) ? kept.filter((item) => isCode(item?.code) && typeof item.key === "string") : []; } catch { return []; } };
// Kept once the link is shared. The last few showings, so an older tab stays the host of its own.
export function keepHost(party) {
  try { window.localStorage.setItem(HOST_KEY, JSON.stringify([party, ...hosted().filter((item) => item.code !== party.code)].slice(0, 6))); } catch { /* Then this browser is a guest after a reload. */ }
}
export const hostKey = (code) => hosted().find((item) => item.code === code)?.key || "";

const FIRST = ["Salty", "Captain", "Sleepy", "Sir", "Spicy", "Tiny", "Big", "Uncle", "Lord", "Crispy", "Sneaky", "Baby", "Doctor", "Extra", "Lost", "Turbo"];
const LAST = ["Nacho", "Popcorn", "Potato", "Pickle", "Noodle", "Waffle", "Cola", "Goose", "Banana", "Burrito", "Pigeon", "Muffin", "Snack", "Toast", "Meatball", "Bean"];
export const nameOf = (look) => `${FIRST[(look >> 2) % 16]} ${LAST[(look >> 9) % 16]}`;
export const newLook = () => crypto.getRandomValues(new Uint32Array(1))[0] & 0xffffff;

export function readMe() {
  let saved = null;
  try { saved = JSON.parse(window.localStorage.getItem(ME_KEY)); } catch { /* Storage is optional. */ }
  const look = Number.isInteger(saved?.look) ? saved.look & 0xffffff : newLook();
  const me = { look, name: typeof saved?.name === "string" ? saved.name.slice(0, 18) : "" };
  keepMe(me);
  return me;
}
export function keepMe(me) { try { window.localStorage.setItem(ME_KEY, JSON.stringify(me)); } catch { /* Storage is optional. */ } }

/*
  Every seat, best first, for somebody who wants to be near "to". The sides come
  first: six seats on both of them, then the row behind joins in, then the one in
  front, where a head would be in the way.
*/
export function seatsNear(room, to) {
  const { row, seat } = clampSeat(room, to);
  const { pitch } = room.seats;
  const here = seatX(room, seat);
  const spots = [];
  for (let at = 0; at < room.seats.rows; at += 1) {
    const away = at - row;
    const cost = away >= 0 ? away * 6.2 : -away * 9.4;
    for (let chair = 1; chair <= seatsPerRow(room); chair += 1) {
      const side = seatX(room, chair) - here;
      // Right before left, so two friends do not both start on one side.
      spots.push({ row: at, seat: chair, cost: cost + Math.abs(side) / pitch + (side < 0 ? 0.01 : 0) });
    }
  }
  return spots.sort((a, b) => a.cost - b.cost).map(({ row: at, seat: chair }) => ({ row: at, seat: chair }));
}
export const isTaken = (people, hall, { row, seat }) => people.some((person) => !person.me && person.hall === hall && person.row === row && person.seat === seat);
export const headOf = (room, person) => { const x = seatX(room, person.seat); return { x, y: Math.max(0, person.row) * room.seats.rise + 1.2, z: rowZ(room, person.row, x) + 0.02 }; };

/*
  The camera for a group picture: in front of everybody, looking back at them.
  Returns the first row too, because the empty seats before it have to go.
*/
export function groupView(room, people, aspect) {
  const heads = people.map((person) => headOf(room, person));
  const [xs, ys, zs] = ["x", "y", "z"].map((axis) => heads.map((head) => head[axis]));
  const [left, right, front, back] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const [low, high] = [Math.min(...ys), Math.max(...ys)];
  const wide = Math.max(2.3, right - left + 1.5);
  const tall = Math.max(1.5, high - low + 1.3);
  const steep = 0.42;
  const far = Math.min(Math.max(1.75, wide / 2 / aspect / steep, tall / 2 / steep), Math.max(1.75, front - 0.7));
  const half = Math.min(1.1, Math.max(0.3, wide / 2 / aspect / far, tall / 2 / far));
  const eye = { x: (left + right) / 2, y: low + 0.28 + far * 0.09, z: front - far };
  const to = { y: (low + high) / 2 - 0.12, z: (front + back) / 2 };
  return { row: Math.min(...people.map((person) => person.row)), view: { eye, yaw: Math.PI, pitch: Math.atan2(to.y - eye.y, to.z - eye.z), lens: (Math.atan(half) * 360) / Math.PI } };
}

function tabId() {
  const fresh = Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  // Survives a reload. A copied tab brings the same id along, but not its name.
  try {
    const old = window.sessionStorage.getItem(TAB_KEY);
    const copied = performance.getEntriesByType?.("navigation")[0]?.type === "navigate";
    if (/^[a-f0-9]{24}$/.test(old || "") && !copied) return old;
    window.sessionStorage.setItem(TAB_KEY, fresh);
  } catch { /* Storage is optional. */ }
  return fresh;
}

/** The line to the room. It comes back by itself after a lost connection. */
export class PartyLine {
  constructor(code, { onPeople, onSeat, onTaken, onArrive, onLeave, onHead, onToss, onShow, onHall, onSignal, onFull, api = resolveMovieAnalyticsApi() || MOVIE_ANALYTICS_API_DEFAULT } = {}) {
    Object.assign(this, { code, api, onPeople, onSeat, onTaken, onArrive, onLeave, onHead, onToss, onShow, onHall, onSignal, onFull });
    this.url = `${api.replace(/^http/, "ws")}/afilm/party/${code}?self=${tabId()}`;
    this.people = new Map();
    this.you = "";
    this.wish = null;
    this.count = 0;
    this.tries = 0;
    // How far the server's clock is ahead of this one.
    this.ahead = 0;
    this.back = () => { if (!document.hidden && !this.live()) { this.tries = 0; this.open(); } };
    document.addEventListener("visibilitychange", this.back);
    window.addEventListener("online", this.back);
    this.pulse = window.setInterval(() => { if (this.live()) this.socket.send("ping"); }, 25_000);
    this.open();
  }
  live() { return this.socket?.readyState === 1; }
  open() {
    window.clearTimeout(this.later);
    if (this.closed || this.socket?.readyState === 0) return;
    const socket = new WebSocket(this.url);
    this.socket = socket;
    socket.onmessage = ({ data }) => { if (this.socket === socket && data !== "pong") this.hear(data); };
    socket.onclose = ({ code }) => {
      if (this.closed || this.socket !== socket || code === 4000 || code === 4001) return;
      this.later = window.setTimeout(() => this.open(), Math.min(15_000, 700 * 1.8 ** this.tries));
      this.tries += 1;
    };
  }
  hear(data) {
    let message;
    try { message = JSON.parse(data); } catch { return; }
    if (message.now) this.ahead = message.now - Date.now();
    if (message.t === "all") {
      this.you = message.you;
      this.tries = 0;
      this.people = new Map(message.people.map((person) => [person.id, person]));
      this.ready = true;
      this.tell();
      this.onShow?.(this.timed(message.show));
      this.onHall?.(this.placed(message.hall));
      if (this.wish) this.ask();
    } else if (message.t === "one") {
      const { person } = message;
      const known = this.people.has(person.id);
      this.people.set(person.id, person);
      this.tell();
      if (person.id === this.you) { if (message.n === this.count) this.onSeat?.(person); } else if (!known) this.onArrive?.(person);
    } else if (message.t === "bye") {
      const gone = this.people.get(message.id);
      if (this.people.delete(message.id)) { this.tell(); this.onLeave?.(gone); }
    } else if (message.t === "taken") { if (message.n === this.count) this.onTaken?.(); }
    else if (message.t === "look") this.onHead?.(message.id, message.y, message.p, message.at);
    else if (message.t === "toss") this.onToss?.(message.id, message.y, message.p, message.at, message.k || 0);
    else if (message.t === "rtc") this.onSignal?.(message.from, message.d);
    else if (message.t === "show") this.onShow?.(this.timed(message.show));
    else if (message.t === "hall") this.onHall?.(this.placed(message.hall));
    else if (message.t === "full") this.onFull?.();
  }
  // The film's place in the words of this browser's own clock.
  timed(show) { return show ? { playing: show.playing, at: show.at, since: show.when - this.ahead, stamp: show.when } : null; }
  placed(hall) { return hall ? { ...hall, since: hall.since - this.ahead, start: hall.start ? hall.start - this.ahead : 0 } : null; }
  tell() { this.onPeople?.([...this.people.values()].map((person) => ({ ...person, me: person.id === this.you }))); }
  // The seats you would like, best first. "seats" is asked again after a lost line.
  sit(wish) { this.wish = wish; if (this.ready && this.live()) this.ask(); }
  ask() {
    this.count += 1;
    const { hall, me, key, seats } = this.wish;
    this.say({ t: "sit", n: this.count, name: me.name || nameOf(me.look), look: me.look, key: key || undefined, hall, seats: seats().slice(0, 160).map(({ row, seat }) => [row, seat]) });
  }
  dress(me, mic = false) { if (this.wish) this.wish = { ...this.wish, me }; this.say({ t: "me", name: me.name || nameOf(me.look), look: me.look, mic }); }
  // "at" only while you fly: where you are in the hall.
  head(y, p, at) { this.say(at ? { t: "look", y, p, at } : { t: "look", y, p }); }
  toss(y, p, at, k = 0) { this.say({ t: "toss", y, p, at, k: k || undefined }); }
  signal(to, d) { this.say({ t: "rtc", to, d }); }
  show(playing, at) { this.say({ t: "show", playing, at }); }
  // The host sets the hall for everyone: lights, trailer, screen shape, countdown.
  hall(change) { this.say({ t: "hall", ...change }); }
  say(message) { if (this.live()) this.socket.send(JSON.stringify(message)); }
  close() {
    this.closed = true;
    window.clearTimeout(this.later);
    window.clearInterval(this.pulse);
    document.removeEventListener("visibilitychange", this.back);
    window.removeEventListener("online", this.back);
    this.socket?.close(1000);
  }
}

// Where a shared film is right now, in seconds.
export const showSpot = (show, now = Date.now()) => (show ? Math.max(0, show.at + (show.playing ? (now - show.since) / 1000 : 0)) : 0);

import { buildMovieShareUrl } from "@/lib/movie";
import { clampSeat, ROOMS, rowLetter } from "@/pages/movie/theatre/rooms";

/*
  A premiere is a link: film, room, row and start time, and each browser counts
  down by its own clock. A link made to watch together also carries a code and
  the host's seat, see party.js.
*/
const HOUR = 3_600_000;
const FAR = 90 * 24 * HOUR;
const UNKNOWN_LENGTH = 3 * HOUR;

// 2026-12-27T19:30Z travels as 20261227T1930Z.
export const stampOf = (time) => `${new Date(time).toISOString().slice(0, 16).replace(/[-:]/g, "")}Z`;

export function timeOf(stamp) {
  const parts = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})Z$/.exec(String(stamp || ""));
  if (!parts) return null;
  const [, year, month, day, hour, minute] = parts.map(Number);
  const time = Date.UTC(year, month - 1, day, hour, minute);
  // Date.UTC rolls 31 February over to March, so check that it reads back.
  return stampOf(time) === stamp ? time : null;
}

export function buildPremiereUrl(media, { room, row, seat, at, party }, baseUrl) {
  const url = new URL(buildMovieShareUrl(media, baseUrl, { ownPage: /\/tt\d+/.test(new URL(baseUrl).pathname) }));
  url.searchParams.set("room", room);
  url.searchParams.set("row", rowLetter(row));
  url.searchParams.set("at", stampOf(at));
  // Friends who open it sit down around this seat, and all meet under this code.
  if (party) { url.searchParams.set("seat", String(seat)); url.searchParams.set("with", party); }
  return url.toString();
}

export function parsePremiere(search, now = Date.now()) {
  const params = search instanceof URLSearchParams ? search : new URLSearchParams(String(search || ""));
  const at = timeOf(params.get("at"));
  if (at == null || at - now > FAR) return null;
  const room = ROOMS.find((item) => item.id === params.get("room")) || ROOMS[0];
  const letter = /^[A-Z]$/i.test(params.get("row") || "") ? params.get("row").toUpperCase().charCodeAt(0) - 65 : room.best.row;
  const plain = { at, room: room.id, row: clampSeat(room, { row: letter, seat: 1 }).row };
  const party = params.get("with");
  if (!/^[a-z0-9]{10}$/.test(party || "")) return plain;
  return { ...plain, party, seat: clampSeat(room, { row: plain.row, seat: /^\d{1,2}$/.test(params.get("seat") || "") ? Number(params.get("seat")) : room.best.seat }).seat };
}

export function lengthOf(runtime) {
  const text = String(runtime || "");
  const hours = Number(/(\d+)\s*h/i.exec(text)?.[1]) || 0;
  const minutes = Number(/(\d+)\s*m/i.exec(text)?.[1]) || (hours ? 0 : Number.parseInt(text, 10) || 0);
  return (hours * 60 + minutes) * 60;
}

// "waiting" before the start, "running" with the second to join at, then "over".
export function premiereState(premiere, now, length = 0) {
  if (!premiere) return { phase: "none", left: 0, elapsed: 0 };
  const gone = now - premiere.at;
  if (gone < 0) return { phase: "waiting", left: Math.ceil(-gone / 1000), elapsed: 0 };
  const limit = length > 0 ? length * 1000 : UNKNOWN_LENGTH;
  return { phase: gone < limit ? "running" : "over", left: 0, elapsed: Math.floor(gone / 1000) };
}

export function countdownText(seconds) {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3600);
  const pad = (value) => String(value).padStart(2, "0");
  const clock = `${hours ? `${hours}:${pad(Math.floor((seconds % 3600) / 60))}` : Math.floor((seconds % 3600) / 60)}:${pad(seconds % 60)}`;
  return days ? `${days} ${days === 1 ? "day" : "days"} ${hours ? `${hours} h` : ""}`.trim() : clock;
}

export function whenText(at, now = Date.now(), locale) {
  const date = new Date(at);
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(date);
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const days = Math.floor((new Date(at).setHours(0, 0, 0, 0) - midnight) / (24 * HOUR) + 0.5);
  if (days === 0) return `Today ${time}`;
  if (days === 1) return `Tomorrow ${time}`;
  return `${new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short" }).format(date)} ${time}`;
}

// Quick times to offer, all on the viewer's own clock and never in the past.
export function quickTimes(now = Date.now()) {
  const next = (minutes) => { const step = 5 * 60_000; return Math.ceil((now + minutes * 60_000) / step) * step; };
  const evening = (days) => { const date = new Date(now); date.setDate(date.getDate() + days); date.setHours(21, 0, 0, 0); return date.getTime(); };
  return [
    { label: "In 10 minutes", at: next(8) },
    { label: "In an hour", at: next(58) },
    ...(evening(0) - now > 70 * 60_000 ? [{ label: "Tonight 21:00", at: evening(0) }] : []),
    { label: "Tomorrow 21:00", at: evening(1) },
  ];
}

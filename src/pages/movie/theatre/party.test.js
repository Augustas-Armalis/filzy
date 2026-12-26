import { describe, expect, it } from "vitest";
import { codeOf as serverCode } from "../../../../workers/signaling/src/party.js";
import { codeOf, groupView, isCode, isTaken, nameOf, seatsNear, showSpot } from "@/pages/movie/theatre/party";
import { buildPremiereUrl, parsePremiere } from "@/pages/movie/theatre/premiere";
import { roomById, ROOMS, seatsPerRow, seatsTotal, seatX } from "@/pages/movie/theatre/rooms";

describe("watching together", () => {
  it("seats friends on both sides of the host before any other row", () => {
    for (const room of ROOMS) {
      const host = room.best;
      const order = seatsNear(room, host);
      expect(order).toHaveLength(seatsTotal(room));
      expect(new Set(order.map(({ row, seat }) => `${row}:${seat}`)).size).toBe(order.length);
      expect(order[0]).toEqual(host);
      expect(order.slice(1, 3).map(({ row, seat }) => [row, seat - host.seat])).toEqual([[host.row, 1], [host.row, -1]]);
      // Everybody within six seats of the host, on either side, sits in the host's own row.
      const firstOther = order.findIndex(({ row }) => row !== host.row);
      const close = order.filter(({ row, seat }) => row === host.row && Math.abs(seatX(room, seat) - seatX(room, host.seat)) / room.seats.pitch <= 6);
      expect(close.length).toBeGreaterThanOrEqual(8);
      expect(order.slice(0, firstOther)).toEqual(expect.arrayContaining(close));
      // The row behind comes before the row in front, where a head is in the way.
      const rows = order.filter(({ row }) => row !== host.row).map(({ row }) => row);
      expect(rows[0]).toBe(host.row + 1);
    }
  });

  it("keeps the seats near a host at the edge inside the hall", () => {
    const room = roomById("noir");
    const order = seatsNear(room, { row: 0, seat: 1 });
    expect(order[0]).toEqual({ row: 0, seat: 1 });
    expect(order.every(({ row, seat }) => row >= 0 && row < room.seats.rows && seat >= 1 && seat <= seatsPerRow(room))).toBe(true);
  });

  it("knows a taken seat, and that your own is not", () => {
    const people = [{ id: "a", hall: "vilnia", row: 7, seat: 16, me: true }, { id: "b", hall: "vilnia", row: 7, seat: 17 }, { id: "c", hall: "noir", row: 7, seat: 18 }];
    expect(isTaken(people, "vilnia", { row: 7, seat: 17 })).toBe(true);
    expect(isTaken(people, "vilnia", { row: 7, seat: 16 })).toBe(false);
    expect(isTaken(people, "vilnia", { row: 7, seat: 18 })).toBe(false);
  });

  it("makes the same code from a key as the server does", async () => {
    const key = "0123456789abcdef0123456789abcdef0123";
    const code = await codeOf(key);
    expect(isCode(code)).toBe(true);
    expect(await serverCode(key)).toBe(code);
    expect(await codeOf(`${key}x`)).not.toBe(code);
  });

  it("carries the host's seat and the code in the link, and reads them back", () => {
    const media = { id: "tt1375666", title: "Inception", mediaType: "movie" };
    const at = Date.UTC(2026, 11, 28, 20, 0);
    const url = buildPremiereUrl(media, { room: "noir", row: 4, seat: 9, at, party: "abcdefghjk" }, "https://filzy.site/movie/tt1375666/");
    const params = new URL(url).searchParams;
    expect(params.get("with")).toBe("abcdefghjk");
    expect(params.get("seat")).toBe("9");
    expect(parsePremiere(params, at - 60_000)).toEqual({ at, room: "noir", row: 4, seat: 9, party: "abcdefghjk" });
    // A link without a code is the old kind, with nothing added.
    const plain = new URL(buildPremiereUrl(media, { room: "noir", row: 4, seat: 9, at }, "https://filzy.site/movie/tt1375666/")).searchParams;
    expect(plain.has("with")).toBe(false);
    expect(parsePremiere(plain, at - 60_000)).toEqual({ at, room: "noir", row: 4 });
    // Nonsense in the link never reaches the room.
    params.set("with", "Not A Code!"); params.set("seat", "999");
    expect(parsePremiere(params, at - 60_000)).toEqual({ at, room: "noir", row: 4 });
  });

  it("tells where the shared film is", () => {
    expect(showSpot(null)).toBe(0);
    expect(showSpot({ playing: true, at: 100, since: 1_000_000 }, 1_030_000)).toBe(130);
    expect(showSpot({ playing: false, at: 100, since: 1_000_000 }, 1_030_000)).toBe(100);
    expect(showSpot({ playing: true, at: 2, since: 1_000_000 }, 990_000)).toBe(0);
  });

  it("frames everybody from the front for the group picture", () => {
    const room = roomById("vilnia");
    const people = [-2, -1, 0, 1, 2].map((offset) => ({ row: room.best.row + (offset === 2 ? 1 : 0), seat: room.best.seat + offset }));
    const { row, view } = groupView(room, people, 16 / 9);
    expect(row).toBe(room.best.row);
    expect(view.yaw).toBeCloseTo(Math.PI);
    // In front of the first of them, never through the screen wall.
    expect(view.eye.z).toBeGreaterThan(0.5);
    expect(view.lens).toBeGreaterThan(20);
    expect(view.lens).toBeLessThan(100);
  });

  it("gives everybody a silly name", () => {
    expect(nameOf(0)).toMatch(/^\w+ \w+$/);
    expect(new Set(Array.from({ length: 400 }, (_, index) => nameOf(index * 7919))).size).toBeGreaterThan(60);
  });
});

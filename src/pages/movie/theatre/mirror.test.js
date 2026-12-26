import { describe, expect, it } from "vitest";
import { shiftAt } from "@/pages/movie/theatre/mirror";
import { keepInside, ROOMS, hallDepth, stageOf } from "@/pages/movie/theatre/rooms";

describe("floor mirror", () => {
  it("reads the lower half from the upper half, flipped", () => {
    // Row y shows the shifted picture at y + shift, which is the picture at y + shift - half a sheet.
    for (const y of [0.5, 0.6, 0.75, 0.9, 1]) expect(y + shiftAt(y) - 0.5).toBeCloseTo(1 - y);
  });
});

describe("flying", () => {
  it("stays inside every hall and above the floor", () => {
    for (const room of ROOMS) {
      for (const at of [{ x: -999, y: -999, z: -999 }, { x: 999, y: 999, z: 999 }, { x: 0, y: -5, z: hallDepth(room) }]) {
        const kept = keepInside(room, at);
        expect(Math.abs(kept.x)).toBeLessThan(room.room.width / 2);
        expect(kept.z).toBeGreaterThan(1);
        expect(kept.z).toBeLessThan(hallDepth(room));
        expect(kept.y).toBeGreaterThan(stageOf(room));
        expect(kept.y).toBeLessThan(room.room.height);
      }
    }
  });
  it("leaves a free spot alone", () => {
    const room = ROOMS[0];
    const spot = { x: 1, y: room.room.height / 2, z: 8 };
    expect(keepInside(room, spot)).toEqual(spot);
  });
});

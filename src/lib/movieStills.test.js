import { describe, expect, it } from "vitest";
import { distinctStills, cropTo, pictureBox, readFrame } from "@/lib/movieStills";
import { reloadWait } from "@/lib/movie";

const frame = (paint) => Array.from({ length: 32 * 18 }, (_, index) => paint(index % 32, Math.floor(index / 32)));

describe("stills from trailers", () => {
  it("drops black fades and title cards", () => {
    expect(readFrame(frame(() => 2))).toBeNull();
    expect(readFrame(frame((x, y) => (y === 9 && x > 8 && x < 24 ? 230 : 1)))).toBeNull();
  });
  it("trims black bars above or beside the picture, and nothing else", () => {
    const box = (paint) => pictureBox(frame(paint), 32, 18);
    expect(box((x, y) => (y < 2 || y > 15 ? 0 : 90))).toEqual({ x: 0, y: 3 / 18 });
    expect(box((x) => (x < 4 || x > 27 ? 0 : 90))).toEqual({ x: 5 / 32, y: 0 });
    expect(box(() => 90)).toEqual({ x: 0, y: 0 });
    expect(box((x, y) => (y < 6 ? 0 : 90))).toEqual({ x: 0, y: 0 });
  });
  it("keeps one of two nearly equal shots", () => {
    const a = { src: "a", ...readFrame(frame((x) => x * 6)) };
    const b = { src: "b", ...readFrame(frame((x) => x * 6 + 3)) };
    const c = { src: "c", ...readFrame(frame((x) => 200 - x * 6)) };
    expect(distinctStills([a, b, c]).map(({ src }) => src)).toEqual(["a", "c"]);
  });
});

describe("pacing the player", () => {
  it("allows three quick reloads, then waits for the oldest to age out", () => {
    expect(reloadWait([], 1000)).toBe(0);
    expect(reloadWait([1000, 2000], 3000)).toBe(0);
    expect(reloadWait([1000, 2000, 3000], 4000)).toBe(8000);
    expect(reloadWait([1000, 2000, 3000, 4000], 12_500)).toBe(500);
    expect(reloadWait([1000, 2000, 3000], 12_001)).toBe(0);
  });

  it("keeps a dark poster with a small bright title whole when strict", () => {
    const light = Array.from({ length: 40 * 20 }, (_, index) => (Math.floor(index / 40) === 2 && index % 40 === 5 ? 200 : Math.floor(index / 40) > 5 && Math.floor(index / 40) < 14 ? 90 : 0));
    expect(pictureBox(light, 40, 20).y).toBeGreaterThan(0.2);
    expect(pictureBox(light, 40, 20, { strict: true }).y).toBeLessThan(0.2);
  });

  it("cuts wide and narrow stills to the same card", () => {
    const wide = cropTo({ box: { x: 0, y: 0.13 }, shape: 2.4 });
    expect(wide.box.y).toBeCloseTo(0.13);
    expect(((1 - 2 * wide.box.x) * 16) / ((1 - 2 * wide.box.y) * 9)).toBeCloseTo(16 / 9, 1);
    const narrow = cropTo({ box: { x: 0.125, y: 0 }, shape: 4 / 3 });
    expect(narrow.box.x).toBeCloseTo(0.125);
    expect(narrow.box.y).toBeCloseTo(0.125);
  });
});

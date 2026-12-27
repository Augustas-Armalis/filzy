import { describe, expect, it } from "vitest";
import { lagOf } from "@/pages/movie/theatre/cinema";
import { outlineOf } from "@/pages/movie/theatre/projection";

const noise = (length, seed) => { let state = seed; let low = 0; return Float32Array.from({ length }, () => { state = (state * 16807) % 2147483647; low += ((state / 2147483647) * 2 - 1 - low) * 0.5; return low; }); };

describe("cinema sound", () => {
  it("finds how late its own sound comes back under a loud film", () => {
    const length = 28_672;
    const sent = noise(length, 7).map((value) => value * 0.02);
    const film = noise(length, 99);
    const late = 1971;
    const heard = Float32Array.from({ length }, (_, i) => (i >= late ? sent[i - late] * 0.98 : 0) + Math.sin(i * 0.006) * 0.2 + film[i] * 0.002);
    const found = lagOf(heard, sent);
    expect(found.lag).toBe(late);
    expect(found.sure).toBeGreaterThan(6.5);
  });
  it("is not sure when nothing comes back", () => {
    expect(lagOf(noise(28_672, 3), noise(28_672, 5)).sure).toBeLessThan(6.5);
  });
});

describe("the hole the film shows through", () => {
  // A camera at z = 10 that looks at the wall, 90 degrees wide.
  const straight = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, -1, 0, 0, 10, 10];
  it("is the screen as it lies in the window", () => {
    const points = outlineOf(straight, { left: -5, right: 5, top: 5, bottom: -5 }, { width: 1000, height: 1000 });
    expect(points.map(([x, y]) => [Math.round(x), Math.round(y)])).toEqual([[250, 250], [750, 250], [750, 750], [250, 750]]);
  });
  it("never leaves for infinity", () => {
    for (const [x, y] of outlineOf(straight, { left: -500, right: 5, top: 500, bottom: -5 }, { width: 1000, height: 1000 })) { expect(Math.abs(x)).toBeLessThan(1500); expect(Math.abs(y)).toBeLessThan(1500); }
  });
});

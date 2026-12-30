import { describe, expect, it } from "vitest";
import { clap, ECHO } from "@/pages/movie/theatre/cinema";
import { outlineOf } from "@/pages/movie/theatre/projection";

describe("cinema sound", () => {
  it("makes the echo of a hall no louder than the film, at any note", () => {
    let state = 11;
    const random = () => { state = (state * 16807) % 2147483647; return state / 2147483647; };
    const rate = 12_000;
    for (const hall of Object.values(ECHO)) {
      const [echo] = clap(rate, hall, random);
      for (let note = 260; note < 5000; note *= 1.031) {
        let [re, im] = [0, 0];
        for (let i = 0; i < echo.length; i += 1) { re += echo[i] * Math.cos((6.28318 * note * i) / rate); im += echo[i] * Math.sin((6.28318 * note * i) / rate); }
        expect(Math.hypot(re, im)).toBeLessThan(0.75);
      }
    }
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

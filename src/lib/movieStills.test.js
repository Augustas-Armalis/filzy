import { describe, expect, it } from "vitest";
import { distinctStills, readFrame } from "@/lib/movieStills";
import { reloadWait } from "@/lib/movie";

const frame = (paint) => Array.from({ length: 32 * 18 }, (_, index) => paint(index % 32, Math.floor(index / 32)));

describe("stills from trailers", () => {
  it("drops black fades and title cards", () => {
    expect(readFrame(frame(() => 2))).toBeNull();
    expect(readFrame(frame((x, y) => (y === 9 && x > 8 && x < 24 ? 230 : 1)))).toBeNull();
  });
  it("notices black bars above and beside the picture", () => {
    expect(readFrame(frame((x, y) => (y < 2 || y > 15 ? 0 : 90)))).toMatchObject({ wide: true, narrow: false });
    expect(readFrame(frame((x) => (x < 4 || x > 27 ? 0 : 90)))).toMatchObject({ wide: false, narrow: true });
    expect(readFrame(frame(() => 90))).toMatchObject({ wide: false, narrow: false });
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
});

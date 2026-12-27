import { describe, expect, it } from "vitest";
import { nameOf, nextOf } from "@/lib/remote";
import { looksLikeTv } from "@/lib/tv";

const box = (left, top, width = 100, height = 40) => ({ box: { left, top, right: left + width, bottom: top + height }, id: `${left},${top}` });

describe("TV remote", () => {
  it("knows TVs from phones and computers", () => {
    for (const agent of ["Mozilla/5.0 (SMART-TV; LINUX; Tizen 5.5) AppleWebKit/537.36 Chrome/69 TV Safari/537.36", "Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 Chrome/79", "Mozilla/5.0 (Linux; Android 9; AFTMM) AppleWebKit/537.36", "Mozilla/5.0 (Linux; Andr0id 9; BRAVIA 4K) AppleWebKit/537.36 OPR/46 OMI/4.13", "Mozilla/5.0 (Linux; Android 12; Google TV Streamer) AppleWebKit/537.36"]) expect(looksLikeTv(agent)).toBe(true);
    for (const agent of ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) Safari/604.1", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/143 Safari/537.36", "Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/130 Mobile", "Mozilla/5.0 (Linux; Tizen 2.3; SAMSUNG SM-Z130H) Mobile Safari/537.3"]) expect(looksLikeTv(agent)).toBe(false);
  });
  it("reads the numbers older sets send", () => {
    expect(nameOf({ keyCode: 10009, key: "Unidentified" })).toBe("Back");
    expect(nameOf({ keyCode: 461 })).toBe("Back");
    expect(nameOf({ keyCode: 415 })).toBe("Play");
    expect(nameOf({ keyCode: 39, key: "Right" })).toBe("ArrowRight");
    expect(nameOf({ keyCode: 70, key: "f", code: "KeyF" })).toBe("KeyF");
  });
  it("stays in the row sideways", () => {
    const from = box(0, 0).box;
    expect(nextOf(from, [box(120, 0), box(240, 0), box(110, 60)], "ArrowRight").id).toBe("120,0");
    expect(nextOf(from, [box(110, 60)], "ArrowRight")).toBeNull();
    expect(nextOf(box(240, 0).box, [box(120, 0), box(0, 0)], "ArrowLeft").id).toBe("120,0");
  });
  it("takes the nearest row up and down, and what sits closest in it", () => {
    const all = [box(0, 100), box(300, 100), box(300, 200)];
    expect(nextOf(box(280, 0).box, all, "ArrowDown").id).toBe("300,100");
    expect(nextOf(box(300, 200).box, all, "ArrowUp").id).toBe("300,100");
  });
});

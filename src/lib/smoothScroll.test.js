import { describe, expect, it } from "vitest";
import { leavesToBrowser } from "@/lib/smoothScroll";

const open = () => false;
describe("smooth scroll", () => {
  it("glides for a vertical wheel, even a slightly tilted one", () => {
    expect(leavesToBrowser({ deltaX: 0, deltaY: 100 }, open)).toBe(false);
    expect(leavesToBrowser({ deltaX: 8, deltaY: 40 }, open)).toBe(false);
  });
  it("leaves sideways swipes to the row under the pointer", () => {
    expect(leavesToBrowser({ deltaX: 40, deltaY: 6 }, open)).toBe(true);
  });
  it("stays out while something covers the page", () => {
    expect(leavesToBrowser({ deltaX: 0, deltaY: 100 }, () => true)).toBe(true);
  });
});

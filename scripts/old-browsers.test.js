import { describe, expect, it } from "vitest";
import { oldCss, oldText, openLists, PICK, settle } from "./old-browsers.mjs";

describe("styles for old browsers", () => {
  it("unwraps layers in their order and keeps plain rules last", () => {
    const css = oldCss("@layer base, utilities; .own{color:#111} @layer utilities{.u{color:#222}} @layer base{.b{color:#333}}");
    expect(css).not.toContain("@layer");
    expect(css.indexOf(".b")).toBeLessThan(css.indexOf(".u"));
    expect(css.indexOf(".u")).toBeLessThan(css.indexOf(".own"));
  });
  it("writes out lists of selectors", () => {
    expect(openLists(".a :is(.b, i) > p")).toEqual([".a .b > p", ".a i > p"]);
    expect(openLists(".a:is(button, .c)")).toEqual(["button.a", ".a.c"]);
  });
  it("keeps a rule alive when only one of its selectors is new", () => {
    expect(oldCss(".a, .b:has(i) { color: #123456 }")).toMatch(/\.a\s*\{[^}]*\}/);
  });
  it("picks the side that wins on a TV", () => {
    expect(settle("max(18px, env(safe-area-inset-top))")).toBe("18px");
    expect(settle("min(100%, 640px)")).toBe("640px");
    expect(settle("clamp(16px, 4vw, 40px)")).toBe("40px");
    expect(settle("calc(max(14px, env(safe-area-inset-bottom)) + 8px)")).toBe("calc(14px + 8px)");
  });
  it("gives a plain value first, and none a variable could spoil", () => {
    expect(oldCss(".a{padding:max(18px, 2px)}")).toContain("padding:18px");
    expect(oldCss(".a{width:min(var(--x), 640px)}")).not.toContain("min(");
  });
  it("turns gaps and shapes into something older browsers know", () => {
    const css = oldCss(".a{display:flex;gap:8px 12px} .c{display:flex;flex-direction:column;gap:6px} .b{aspect-ratio:16 / 9} img.d{aspect-ratio:2/3}");
    expect(css).toContain("html.no-gap .a>*+*{margin-left:12px}");
    expect(css).toContain("html.no-gap .c>*+*{margin-top:6px}");
    expect(css).toMatch(/html\.no-ratio \.b:{1,2}before\{[^}]*padding-top:56\.25%/);
    expect(css).toContain("html.no-ratio .b>img");
    expect(css).not.toContain("html.no-ratio img");
    expect(oldCss(".f{aspect-ratio:var(--shape)}")).toMatch(/padding-top:calc\(100% ?\/ ?var\(--shape\)\)/);
  });
  it("leaves no units or queries an old TV cannot read", () => {
    expect(oldCss("@container (max-width: 600px){.a{height:100dvh;width:50cqw;inset:0}}")).not.toMatch(/container|dvh|cqw|inset/);
  });
  it("drops container names and never lets a box spill", () => {
    const css = oldCss(".a{container-type:size;overflow:clip;color:#123456}");
    expect(css).not.toContain("container");
    expect(css).toContain("overflow:hidden");
  });
  it("translates the styles inside a script", () => {
    const code = oldText("(x=document.createElement(\"style\")).textContent='@layer a{.q{inset:0}}';");
    expect(code).not.toContain("@layer");
    expect(code).toContain(".q{");
  });
  it("is a script that reads as plain old JavaScript", () => {
    expect(() => new Function(PICK)).not.toThrow();
    expect(PICK).not.toMatch(/=>|\?\.|\blet\b|\bconst\b|`/);
  });
});

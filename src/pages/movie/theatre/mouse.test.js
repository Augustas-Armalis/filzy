// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MouseHold } from "@/pages/movie/theatre/mouse";

describe("the mouse while you fly", () => {
  let node; let hold; let onEscape; let onTurn; let onChange; let owner; let focus; let refuse;
  const lock = (to) => { owner = to; document.dispatchEvent(new Event("pointerlockchange")); };
  const key = (type, name, more = {}) => window.dispatchEvent(Object.assign(new Event(type), { key: name, ...more }));
  const settle = async () => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); };
  beforeEach(() => {
    vi.useFakeTimers();
    owner = null; focus = true; refuse = false;
    Object.defineProperty(document, "pointerLockElement", { configurable: true, get: () => owner });
    document.hasFocus = () => focus;
    document.exitPointerLock = vi.fn(() => lock(null));
    node = document.createElement("div");
    node.requestPointerLock = vi.fn(async () => { if (refuse) throw new Error("no"); lock(node); });
    onEscape = vi.fn(); onTurn = vi.fn(); onChange = vi.fn();
    hold = new MouseHold(node, { onEscape, onTurn, onChange });
  });
  afterEach(() => { hold.dispose(); vi.useRealTimers(); });

  it("lands on Esc", async () => {
    hold.take(); await settle();
    expect(hold.state).toBe("held");
    vi.advanceTimersByTime(3000);
    lock(null); vi.advanceTimersByTime(200);
    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  it("leaves the pointer alone while you drag a slider in a menu", async () => {
    hold.take(); await settle();
    vi.advanceTimersByTime(3000);
    refuse = true; focus = false; window.dispatchEvent(new Event("blur")); lock(null);
    vi.advanceTimersByTime(500); focus = true; window.dispatchEvent(new Event("focus")); await settle();
    expect(hold.state).toBe("loose");
    refuse = false;
    const slider = document.body.appendChild(document.createElement("input"));
    slider.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    vi.advanceTimersByTime(5000); await settle();
    expect(hold.state).toBe("loose");
    expect(onEscape).not.toHaveBeenCalled();
    hold.take(); await settle();
    expect(hold.state).toBe("held");
    slider.remove();
  });

  it("keeps flying through another window and holds the mouse again on the way back", async () => {
    hold.take(); await settle();
    vi.advanceTimersByTime(3000);
    // The lock can go before the window says that it lost the focus.
    lock(null); focus = false; window.dispatchEvent(new Event("blur"));
    vi.advanceTimersByTime(4000);
    expect(onEscape).not.toHaveBeenCalled();
    expect(hold.state).toBe("loose");
    focus = true; window.dispatchEvent(new Event("focus")); await settle();
    expect(hold.state).toBe("held");
  });

  it("does not take a screenshot for Esc, and leaves the pointer alone until a click", async () => {
    hold.take(); await settle();
    vi.advanceTimersByTime(3000);
    key("keydown", "Meta", { metaKey: true }); vi.advanceTimersByTime(400);
    lock(null); vi.advanceTimersByTime(5000);
    expect(onEscape).not.toHaveBeenCalled();
    expect(hold.state).toBe("loose");
    expect(node.requestPointerLock).toHaveBeenCalledTimes(1);
    hold.take(); await settle();
    expect(hold.state).toBe("held");
  });

  it("asks again when the browser refuses for a moment, and says so when it never can", async () => {
    refuse = true; hold.take(); await settle();
    expect(hold.state).toBe("never");
    refuse = false; hold.take(); await settle();
    expect(hold.state).toBe("held");
    focus = false; lock(null); vi.advanceTimersByTime(500);
    focus = true; refuse = true; hold.take(); await settle();
    expect(hold.state).toBe("loose");
    refuse = false; vi.advanceTimersByTime(1500); await settle();
    expect(hold.state).toBe("held");
  });

  it("turns only while it holds the mouse, and not by the jump of a change", async () => {
    const moved = () => document.dispatchEvent(Object.assign(new Event("mousemove"), { movementX: 5, movementY: 2 }));
    moved(); expect(onTurn).not.toHaveBeenCalled();
    hold.take(); await settle(); moved(); expect(onTurn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100); moved(); expect(onTurn).toHaveBeenCalledWith(5, 2);
    hold.drop(); moved(); expect(onTurn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(500); expect(onEscape).not.toHaveBeenCalled();
  });
});

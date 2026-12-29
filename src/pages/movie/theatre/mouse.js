/*
  The mouse while you fly. The page holds on to it, so that you can turn for ever.

  A browser takes it away again for two very different reasons: somebody pressed
  Esc and wants to go back, or they took a screenshot, went to another window or
  looked at another space. Only the first one ends the flight. After anything else
  you keep flying with the pointer on the screen, and it is held again as soon as
  you come back, click, or press a key to fly.
*/
const SETTLE = 130;
// Chrome refuses for a little more than a second after it gave the mouse back.
const AGAIN = 1350;
// The first move after a change is the distance the pointer jumped, not yours.
const JUMP = 60;

export class MouseHold {
  // onEscape: Esc was pressed. onChange: "held", "loose", or "never" where a page cannot hold it.
  constructor(node, { onEscape, onTurn, onChange }) {
    Object.assign(this, { node, onEscape, onTurn, onChange });
    this.wanted = false;
    this.asking = false;
    this.held = false;
    this.worked = false;
    this.state = "";
    this.changed = 0;
    this.missed = -1e9;
    this.off = [];
    const on = (target, name, act) => { target.addEventListener(name, act, true); this.off.push(() => target.removeEventListener(name, act, true)); };
    on(document, "pointerlockchange", () => this.change());
    on(document, "pointerlockerror", () => this.refused());
    on(document, "mousemove", (moved) => { if (this.held && performance.now() - this.changed > JUMP) this.onTurn(moved.movementX, moved.movementY); });
    on(document, "visibilitychange", () => { if (document.hidden) this.missed = performance.now(); });
    // The film's own frame can take the focus too, that is no reason for anything.
    on(window, "blur", () => { if (!document.hasFocus()) this.missed = performance.now(); });
    on(window, "focus", () => { if (this.wanted && !this.held) this.take(); });
    // Pressing a button or a slider with a free pointer: it must not be taken away halfway.
    on(window, "pointerdown", (pressed) => { if (this.wanted && !this.held && pressed.target?.closest?.("button, input, select, a, [role=slider], [role=dialog]")) this.rest(); });
    // A screenshot begins with one of these, and the page never hears the rest of it.
    on(window, "keydown", (pressed) => { if (pressed.key === "Meta" || pressed.metaKey || pressed.key === "PrintScreen" || pressed.code === "KeyF") this.missed = performance.now(); });
    on(window, "keyup", (released) => { if (released.key === "Meta" || released.key === "PrintScreen") this.missed = performance.now(); });
  }

  say(state) { if (state === this.state) return; this.state = state; this.onChange(state); }

  take() {
    this.wanted = true;
    if (this.held || (this.asking && performance.now() - this.asked < AGAIN)) return;
    if (!this.node.requestPointerLock) { this.say("never"); return; }
    this.asking = true;
    this.asked = performance.now();
    window.clearTimeout(this.lost);
    // An older browser gives no promise, only the two events above.
    try { this.node.requestPointerLock()?.catch?.(() => this.refused()); } catch { this.refused(); }
  }
  refused() {
    if (!this.asking) return;
    this.asking = false;
    if (!this.wanted) return;
    this.say(this.worked ? "loose" : "never");
    window.clearTimeout(this.again);
    if (this.worked) this.again = window.setTimeout(() => { if (this.wanted && !this.held && document.hasFocus()) this.take(); }, AGAIN);
  }
  change() {
    const held = document.pointerLockElement === this.node;
    this.changed = performance.now();
    if (held) {
      this.asking = false; this.held = true; this.worked = true;
      window.clearTimeout(this.lost); window.clearTimeout(this.again);
      if (!this.wanted) { document.exitPointerLock(); return; }
      this.say("held");
      return;
    }
    if (!this.held) return;
    this.held = false;
    if (!this.wanted) return;
    // Which of the two it was shows a moment later, the window's own news can come after this.
    const at = performance.now();
    window.clearTimeout(this.lost);
    this.lost = window.setTimeout(() => {
      if (!this.wanted || this.held) return;
      const elsewhere = document.hidden || !document.hasFocus() || at - this.missed < 1800;
      this.say("loose");
      if (!elsewhere) this.onEscape();
    }, SETTLE);
  }
  // Something on the page wants to be clicked. The flight goes on.
  rest() { this.drop(); this.say("loose"); }
  // Give it back, the flight is over.
  drop() {
    this.wanted = false; this.asking = false;
    window.clearTimeout(this.lost); window.clearTimeout(this.again);
    if (document.pointerLockElement === this.node) document.exitPointerLock();
    this.held = false;
    this.say("");
  }
  dispose() { this.drop(); this.off.forEach((stop) => stop()); }
}

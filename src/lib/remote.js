/*
  A TV remote for the whole site. The arrows move a clear white ring from one
  button to the next, OK presses it, Back goes back. While a film fills the
  screen, left and right skip, up and down bring the controls. The film page
  already listens to keys, so the remote speaks to it in keys.
*/
const NAMES = {
  13: "Enter", 27: "Escape", 32: "Space", 37: "ArrowLeft", 38: "ArrowUp", 39: "ArrowRight", 40: "ArrowDown",
  // Back on Samsung, LG and others.
  10009: "Back", 461: "Back", 166: "Back", 8: "Backspace",
  415: "Play", 19: "Pause", 10252: "PlayPause", 179: "PlayPause", 413: "Stop", 178: "Stop",
  412: "Rewind", 227: "Rewind", 417: "Forward", 228: "Forward",
};
const KEYS = { GoBack: "Back", BrowserBack: "Back", XF86Back: "Back", MediaPlay: "Play", MediaPause: "Pause", MediaPlayPause: "PlayPause", MediaStop: "Stop", MediaRewind: "Rewind", MediaFastForward: "Forward", Up: "ArrowUp", Down: "ArrowDown", Left: "ArrowLeft", Right: "ArrowRight" };
export const nameOf = (event) => KEYS[event.key] || NAMES[event.keyCode] || (event.code === "BrowserBack" ? "Back" : event.code || event.key);

const REACH = "a[href], button, input, select, textarea, [tabindex]";
const SKIP = { ArrowLeft: 1, ArrowRight: 1, ArrowUp: 1, ArrowDown: 1 };

/*
  The next thing in a direction. Sideways stays in the same row. Up and down take
  the nearest row, and in it whatever sits closest above or below.
*/
export function nextOf(from, all, way) {
  const sideways = way === "ArrowLeft" || way === "ArrowRight";
  const forward = way === "ArrowRight" || way === "ArrowDown";
  const [start, end, low, high] = sideways ? ["left", "right", "top", "bottom"] : ["top", "bottom", "left", "right"];
  const middle = (box) => (box[start] + box[end]) / 2;
  let best = null;
  let least = Infinity;
  for (const item of all) {
    const { box } = item;
    const ahead = forward ? middle(box) - middle(from) : middle(from) - middle(box);
    if (ahead < 4) continue;
    const gap = Math.max(0, forward ? box[start] - from[end] : from[start] - box[end]);
    const shared = Math.min(box[high], from[high]) - Math.max(box[low], from[low]);
    if (sideways && shared < Math.min(box[high] - box[low], from[high] - from[low]) * 0.3) continue;
    // Something that merely overlaps sideways is not above or below.
    if (!sideways && gap === 0 && ahead < (from[end] - from[start]) * 0.5) continue;
    const beside = shared > 0 ? Math.abs((box[low] + box[high]) - (from[low] + from[high])) * 0.12 : -shared + 40;
    const cost = gap + ahead * 0.15 + beside * (sideways ? 3 : 1.4);
    if (cost < least) { least = cost; best = item; }
  }
  return best;
}

const shown = (node) => { const box = node.getBoundingClientRect(); return box.width > 2 && box.height > 2 ? box : null; };
function reachable(inside) {
  const found = [];
  for (const node of inside.querySelectorAll(REACH)) {
    if (node.disabled || node.type === "hidden" || node.getAttribute("tabindex") === "-1" || node.closest("[inert], [aria-hidden='true']")) continue;
    // Another site in another tab is a dead end with a remote.
    if (node.target === "_blank") continue;
    const box = shown(node);
    if (!box || box.bottom < -window.innerHeight * 1.5 || box.top > window.innerHeight * 2.5) continue;
    if (window.getComputedStyle(node).visibility === "hidden") continue;
    found.push({ node, box });
  }
  return found;
}

export function startRemote() {
  const root = document.documentElement;
  root.classList.add("is-tv");
  const own = new WeakSet();
  // A whole panel can hold the focus too. Only things to press count.
  const on = () => { const node = document.activeElement; return node && node.matches(REACH) && node.getAttribute("tabindex") !== "-1" ? node : null; };
  // Say it as the key the page knows. True if the page took it.
  const say = (code, target = document.body) => {
    const event = new KeyboardEvent("keydown", { key: code === "Space" ? " " : code.replace(/^Key(.)$/, (_, letter) => letter.toLowerCase()), code, bubbles: true, cancelable: true });
    own.add(event);
    return !target.dispatchEvent(event);
  };
  const focus = (node) => {
    node.focus({ preventScroll: true });
    if (!node.closest(".af-stage.is-immersive, .af-stage.is-cinema, .af-stage:fullscreen")) node.scrollIntoView({ block: "center", inline: "center" });
  };
  const film = () => { const stage = document.querySelector(".af-stage"); return stage && (stage.matches(".is-immersive, .is-cinema") || document.fullscreenElement || document.webkitFullscreenElement) ? stage : null; };
  const top = () => { const all = [...document.querySelectorAll("[role='dialog'], .af-panel, [aria-modal='true']")].filter((node) => shown(node) && !node.querySelector(".af-room__top")); return all[all.length - 1] || null; };
  const playing = () => Boolean(document.querySelector(".af-chrome button[aria-label^='Pause']"));

  const first = (inside) => {
    const all = reachable(inside).filter(({ box }) => box.top >= 0 && box.bottom <= window.innerHeight + 60);
    return (all.find(({ node }) => node.matches(".af-stage__play, .af-button.is-primary")) || all.find(({ node }) => !node.closest("header, nav")) || all[0])?.node;
  };

  const go = (way) => {
    const over = top();
    const stage = film();
    const step = stage?.dataset.step;
    const here = on();
    const inside = over || stage || document;
    const held = here && inside.contains(here) && shown(here);
    if (!over && stage && !held) {
      // The hall moves between halls and seats by itself.
      if (step === "seats") return false;
      if (step === "tour" && way !== "ArrowUp") return false;
      if (step !== "tour" && (way === "ArrowLeft" || way === "ArrowRight")) return false;
      const node = way === "ArrowUp" && step ? [...stage.querySelectorAll(".af-room__top button")].find(shown) : stage.querySelector(".af-chrome button") || first(stage);
      if (node) { focus(node); return true; }
      return false;
    }
    if (!held) { const node = first(inside); if (node) focus(node); return Boolean(node); }
    if (here.matches("input[type='range']") && (way === "ArrowLeft" || way === "ArrowRight")) return false;
    if (here.matches("input:not([type='range']):not([type='checkbox']), textarea") && (way === "ArrowLeft" || way === "ArrowRight") && here.value) return false;
    let all = reachable(inside).filter(({ node }) => node !== here);
    // In the hall the top bar and the film's controls are two separate rows.
    if (stage && !over) { const bar = here.closest(".af-room__top, .af-chrome"); if (bar) all = all.filter(({ node }) => bar.contains(node)); }
    const next = nextOf(held, all, way);
    if (next) focus(next.node);
    else if (stage && !over && (way === "ArrowUp" || way === "ArrowDown")) here.blur();
    return true;
  };

  window.addEventListener("keydown", (event) => {
    if (own.has(event)) return;
    const name = nameOf(event);
    const take = () => { event.preventDefault(); event.stopImmediatePropagation(); };
    const typing = on()?.matches("input:not([type='range']), textarea");
    if (SKIP[name]) {
      if (go(name)) take();
      // Older sets send only a number, and the page listens for names.
      else if (event.code !== name) { take(); say(name, on() || document.body); }
      return;
    }
    if (name === "Back" || name === "Escape" || (name === "Backspace" && !typing)) {
      take();
      // First out of the buttons, then out of the hall or the full screen.
      if (film() && !top() && on() && film().contains(on())) { on().blur(); return; }
      if (say("Escape", on() || document.body)) return;
      if (document.fullscreenElement || document.webkitFullscreenElement) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
      if (top()) return;
      window.history.back();
      return;
    }
    if (name === "Play" || name === "Pause" || name === "PlayPause") { take(); if (name === "PlayPause" || (name === "Play") !== playing()) say("KeyK"); return; }
    if (name === "Stop") { take(); if (playing()) say("KeyK"); return; }
    if (name === "Rewind" || name === "Forward") { take(); say(name === "Rewind" ? "ArrowLeft" : "ArrowRight"); return; }
    if (name === "Enter") {
      const here = on();
      // On a TV a film starts filling the screen.
      if (here && !film() && here.matches(".af-stage__play")) window.setTimeout(() => { if (!film()) say("KeyF"); }, 60);
      if (!here && film() && !/tour|seats/.test(film().dataset.step || "")) { take(); say("KeyK"); return; }
      if (event.code !== "Enter" && !here) { take(); say("Enter"); }
    }
  }, true);

  // The film's own frame would swallow the remote, so keys always come back to the page.
  const back = () => window.setTimeout(() => { const frame = document.activeElement; if (frame?.tagName === "IFRAME" && !frame.closest(".is-open")) { frame.blur(); window.focus(); } }, 0);
  window.addEventListener("blur", back);
  document.addEventListener("focusin", back);
}

import Lenis from "lenis";

/*
  A short glide for the mouse wheel and trackpad. It keeps out of the way when
  something else should scroll: phones, sideways swipes over a row, an open
  search or picture, and the theatre.
*/
let lenis = null;

const sideways = ({ deltaX, deltaY }) => Math.abs(deltaX) > Math.abs(deltaY);
const covered = () => getComputedStyle(document.documentElement).overflowY === "hidden" || Boolean(document.querySelector("dialog[open]"));
export const leavesToBrowser = (wheel, isCovered = covered) => sideways(wheel) || isCovered();

export function startSmoothScroll() {
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (lenis || calm || window.matchMedia("(pointer: coarse)").matches) return () => {};
  lenis = new Lenis({ autoRaf: true, lerp: 0.18, smoothWheel: true, allowNestedScroll: true, virtualScroll: (wheel) => !leavesToBrowser(wheel) });
  return () => { lenis?.destroy(); lenis = null; };
}

// Moves at once. A glide still under way would otherwise pull the page back.
export function jumpTo(top) {
  if (!lenis) { window.scrollTo({ top, behavior: "instant" }); return; }
  lenis.resize();
  lenis.scrollTo(top, { immediate: true, force: true });
}

export function glideTo(node) {
  if (!node) return;
  if (!lenis) { node.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
  lenis.scrollTo(node, { offset: -Math.max(0, (window.innerHeight - node.offsetHeight) / 2), duration: 0.9 });
}

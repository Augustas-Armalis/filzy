import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

export function isAppleTouch() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

/*
  iPhone Safari gives full screen to a page's own videos only, never to a page,
  and the film is inside another site's frame. But turned sideways, with
  Safari's bars tucked away, a page covers the whole screen. Safari tucks them
  away after a real swipe and not for a script, so while they show, the player
  lets a swipe scroll the page behind it. Once they are gone it holds still.
*/
export const bareScreen = window.matchMedia("(hover: none) and (pointer: coarse)").matches
  && !document.documentElement.requestFullscreen && !document.documentElement.webkitRequestFullscreen;

const GROW_MS = 460;
const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

// Where the player sits: the corner it is drawn from, its own size and its turn.
function place(node) {
  const { left, right, top, width, height } = node.getBoundingClientRect();
  const { transform } = getComputedStyle(node);
  const turned = transform !== "none" && Math.abs(new DOMMatrix(transform).b) > 0.5;
  return turned ? { x: right, y: top, w: height, h: width, turn: 90 } : { x: left, y: top, w: width, h: height, turn: 0 };
}

/** Fills the page with the player, and grows it there from where it was. */
export function useFilledScreen(stage) {
  const [filled, setFilled] = useState(false);
  const [bars, setBars] = useState(false);
  const before = useRef(null);

  const fill = useCallback((next, { grow = true } = {}) => {
    setFilled((now) => {
      if (now !== next) before.current = grow && stage.current ? place(stage.current) : null;
      return next;
    });
  }, [stage]);

  useLayoutEffect(() => {
    const node = stage.current;
    const root = document.documentElement;
    const from = before.current;
    before.current = null;
    const scrolled = window.scrollY;
    if (filled) { root.classList.add("af-immersive"); root.classList.toggle("af-roomy", bareScreen); }
    if (from && node && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const to = place(node);
      if (to.w && to.h) {
        const move = (x, y, turn, w, h) => ({ transform: `translate(${x}px, ${y}px) rotate(${turn}deg) scale(${w}, ${h})`, transformOrigin: "0 0", zIndex: 90 });
        node.animate([move(from.x - to.x, from.y - to.y, from.turn, from.w / to.w, from.h / to.h), move(0, 0, to.turn, 1, 1)], { duration: GROW_MS, easing: EASE });
      }
    }
    if (!filled) return undefined;
    return () => { root.classList.remove("af-immersive", "af-roomy"); window.scrollTo({ top: scrolled, behavior: "instant" }); };
  }, [filled, stage]);

  useEffect(() => {
    if (!filled || !bareScreen) { setBars(false); return undefined; }
    const probe = document.createElement("div");
    probe.style.cssText = "position:fixed;top:0;width:0;height:100lvh;visibility:hidden";
    document.body.append(probe);
    const look = () => setBars(window.innerHeight < probe.offsetHeight - 12);
    look();
    window.addEventListener("resize", look);
    return () => { window.removeEventListener("resize", look); probe.remove(); };
  }, [filled]);

  return { filled, fill, bars };
}

/** Turning the phone fills the screen, turning it back returns to the page. */
export function useTurnToFill({ ready, filled, fill }) {
  const turned = useRef(false);
  const now = useRef({});
  now.current = { ready, filled, fill };
  useEffect(() => { if (!filled) turned.current = false; }, [filled]);
  // A film started with the phone already on its side fills the screen too.
  useEffect(() => {
    if (!bareScreen || !ready || now.current.filled || !window.matchMedia("(orientation: landscape)").matches) return;
    turned.current = true;
    now.current.fill(true);
  }, [ready]);
  useEffect(() => {
    if (!bareScreen) return undefined;
    const side = window.matchMedia("(orientation: landscape)");
    const turn = () => {
      const { ready: may, filled: already, fill: go } = now.current;
      if (side.matches && may && !already) { turned.current = true; go(true, { grow: false }); }
      else if (!side.matches && turned.current) { turned.current = false; go(false, { grow: false }); }
    };
    side.addEventListener("change", turn);
    return () => side.removeEventListener("change", turn);
  }, []);
}

/** Two fingers apart fill the screen, together show the whole picture. */
export function usePinch(stage, active, onPinch) {
  useEffect(() => {
    const node = stage.current;
    if (!node || !active) return undefined;
    const hold = (event) => event.preventDefault();
    const end = (event) => { event.preventDefault(); if (event.scale > 1.08) onPinch(true); else if (event.scale < 0.92) onPinch(false); };
    node.addEventListener("gesturestart", hold, { passive: false });
    node.addEventListener("gesturechange", hold, { passive: false });
    node.addEventListener("gestureend", end, { passive: false });
    return () => { node.removeEventListener("gesturestart", hold); node.removeEventListener("gesturechange", hold); node.removeEventListener("gestureend", end); };
  }, [active, onPinch, stage]);
}

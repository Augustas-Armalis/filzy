import { useLayoutEffect, useRef } from "react";
import { animate } from "framer-motion";

/*
  One motion language for the whole page: things arrive from slightly below,
  out of a blur, one after another in reading order. Everything runs once, on
  opacity, transform and filter only, and cleans up after itself so nothing is
  left for scrolling to repaint.
*/
export const EASE = [0.22, 1, 0.36, 1];
const STEP = 0.05;
const LONGEST_WAIT = 0.45;

export const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const stagger = {
  hidden: {},
  shown: { transition: { staggerChildren: 0.07, delayChildren: 0.06 } },
  gone: { transition: { staggerChildren: 0.025 } },
};
export const rise = {
  hidden: { opacity: 0, y: 28, filter: "blur(12px)" },
  shown: { opacity: 1, y: 0, filter: "blur(0px)", transition: { duration: 0.75, ease: EASE } },
  gone: { opacity: 0, y: -14, filter: "blur(8px)", transition: { duration: 0.22, ease: "easeIn" } },
};

let observer = null;

function play(node, order) {
  const delay = Math.min(order * STEP, LONGEST_WAIT);
  const frames = calm() ? { opacity: [0, 1] } : { opacity: [0, 1], y: [26, 0], filter: ["blur(10px)", "blur(0px)"] };
  const clear = () => { node.style.opacity = ""; node.style.transform = ""; node.style.filter = ""; node.style.willChange = ""; };
  node.style.willChange = "opacity, transform, filter";
  animate(node, frames, calm() ? { duration: 0.2 } : { duration: 0.7, delay, ease: EASE }).then(clear, clear);
}

// Everything that scrolls into view together shares one callback, so its order
// on screen sets the stagger without any item knowing about the others.
function watcher() {
  observer ||= new IntersectionObserver((entries) => {
    entries.filter((entry) => entry.isIntersecting)
      .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top || a.boundingClientRect.left - b.boundingClientRect.left)
      .forEach((entry, order) => { observer.unobserve(entry.target); play(entry.target, order); });
  }, { rootMargin: "0px 0px -3% 0px" });
  return observer;
}

export function useReveal(existing) {
  const own = useRef(null);
  const ref = existing || own;
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || !("IntersectionObserver" in window)) return undefined;
    node.style.opacity = "0";
    watcher().observe(node);
    return () => { observer.unobserve(node); };
  }, [ref]);
  return ref;
}

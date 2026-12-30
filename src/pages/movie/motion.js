import { useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";

/*
  One motion language for the whole page: things drift up into place, one after
  another in reading order, once, the way lights come up in a cinema. Words come
  out of a soft blur. Pictures and logos only fade and move, because a blurred
  picture turns sharp in one visible jump.

  Everything here runs as a native animation of opacity, transform and filter,
  written as whole "transform" strings. Framer's y and scale shorthands are
  drawn by script on every frame, which is what made Safari stutter.
*/
export const EASE = [0.22, 1, 0.36, 1];
export const SOFT = [0.22, 0.7, 0.2, 1];
const OUT = "cubic-bezier(0.22, 0.7, 0.2, 1)";
const STEP = 80;
const LONGEST_WAIT = 640;
const LENGTH = 1150;
const PATIENCE = 500;
// True in every Safari, on Mac and on iPhone.
export const heavyBlur = typeof window !== "undefined" && "GestureEvent" in window;

export const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const stagger = {
  hidden: {},
  shown: { transition: { staggerChildren: 0.1, delayChildren: 0.1 } },
  gone: { transition: { staggerChildren: 0.025 } },
};
export const rise = {
  hidden: { opacity: 0, transform: "translateY(26px)", filter: "blur(8px)" },
  shown: { opacity: 1, transform: "translateY(0px)", filter: "blur(0px)", transition: { duration: 1.05, ease: SOFT }, transitionEnd: { transform: "none", filter: "none" } },
  gone: { opacity: 0, transform: "translateY(-12px)", filter: "blur(6px)", transition: { duration: 0.28, ease: "easeIn" } },
};
// The same move without the blur, for anything that holds a logo or a picture.
export const lift = {
  hidden: { opacity: 0, transform: "translateY(26px)" },
  shown: { opacity: 1, transform: "translateY(0px)", transition: { duration: 1.05, ease: SOFT }, transitionEnd: { transform: "none" } },
  gone: { opacity: 0, transform: "translateY(-12px)", transition: { duration: 0.28, ease: "easeIn" } },
};

const PICTURES = ".af-card, .af-resume, .af-episode, .af-trailer, .af-still";

function play(node, order) {
  node.style.opacity = "";
  if (!node.animate) return;
  if (calm()) { node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 }); return; }
  const picture = node.matches(PICTURES);
  const from = { opacity: 0, transform: picture ? "translateY(34px) scale(0.965)" : "translateY(20px)" };
  const to = { opacity: 1, transform: "none" };
  if (!picture && !node.querySelector("img, svg, button")) { from.filter = "blur(8px)"; to.filter = "blur(0px)"; }
  node.animate([from, to], { duration: LENGTH, delay: Math.min(order * STEP, LONGEST_WAIT), easing: OUT, fill: "backwards" });
}

// Waits a moment for the pictures, so a row arrives complete and not in two steps.
function whenReady(nodes, start) {
  const waiting = nodes.flatMap((node) => [...node.querySelectorAll("img")]).filter((image) => !image.complete);
  if (!waiting.length) { start(); return; }
  const settled = Promise.all(waiting.map((image) => new Promise((resolve) => { image.addEventListener("load", resolve, { once: true }); image.addEventListener("error", resolve, { once: true }); })));
  Promise.race([settled, new Promise((resolve) => { window.setTimeout(resolve, PATIENCE); })]).then(start);
}

let observer = null;
// A row arrives as one: what is on screen staggers in, the rest is simply there
// when you swipe to it. Holds the waiting items, or null once the row has played.
const rows = new WeakMap();

// Everything that scrolls into view together shares one callback, so its order
// on screen sets the stagger without any item knowing about the others.
function watcher() {
  observer ||= new IntersectionObserver((entries) => {
    let order = 0;
    entries.filter((entry) => entry.isIntersecting)
      .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top || a.boundingClientRect.left - b.boundingClientRect.left)
      .forEach(({ target }) => {
        observer.unobserve(target);
        const waiting = rows.get(target);
        if (!waiting) { play(target, order++); return; }
        rows.set(target, null);
        const items = [...waiting].map((node) => ({ node, left: Math.round(node.getBoundingClientRect().left) })).sort((a, b) => a.left - b.left);
        const columns = [...new Set(items.map((item) => item.left))];
        const seen = items.filter(({ left }) => left < window.innerWidth);
        items.forEach(({ node, left }) => { if (left >= window.innerWidth) node.style.opacity = ""; });
        whenReady(seen.map(({ node }) => node), () => seen.forEach(({ node, left }) => play(node, columns.indexOf(left))));
      });
  }, { rootMargin: "0px 0px -4% 0px" });
  return observer;
}

export function useReveal(existing) {
  const own = useRef(null);
  const ref = existing || own;
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || !("IntersectionObserver" in window)) return undefined;
    const row = node.closest(".af-rail__track");
    if (row && rows.get(row) === null) return undefined;
    // Posters further down the wall are simply there. Fifty of them rising at
    // once is what made scrolling stutter.
    if (node.closest(".af-grid") && node.getBoundingClientRect().top > window.innerHeight) return undefined;
    node.style.opacity = "0";
    if (!row) { watcher().observe(node); return () => observer.unobserve(node); }
    if (!rows.has(row)) rows.set(row, new Set());
    rows.get(row).add(node);
    watcher().observe(row);
    return () => { rows.get(row)?.delete(node); };
  }, [ref]);
  return ref;
}

// The picture you press grows into the player, and shrinks back on the way out.
// Browsers without view transitions just change the page.
export function morph(from, update, to) {
  if (!from || !document.startViewTransition || calm()) { update(); return; }
  const name = (node, value) => { if (node) node.style.viewTransitionName = value; };
  let target = null;
  name(from, "af-film");
  const run = document.startViewTransition(() => {
    name(from, "");
    flushSync(update);
    target = to();
    name(target, "af-film");
  });
  const clear = () => { name(from, ""); name(target, ""); };
  run.ready.catch(() => {});
  run.finished.then(clear, clear);
}

export const onScreen = (node) => {
  if (!node?.isConnected) return false;
  const { top, bottom, left, right, width } = node.getBoundingClientRect();
  return width > 0 && bottom > 60 && top < window.innerHeight - 60 && right > 0 && left < window.innerWidth;
};

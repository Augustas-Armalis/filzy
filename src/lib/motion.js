// Shared motion tokens, in one place so every page moves the same way.
//
// Things that enter ease out: fast start, soft landing. Things that leave are
// quicker and quieter than things that arrive, and old and new content overlap
// instead of waiting for each other, so nothing ever feels like it is loading.

export const EASE_OUT = [0.22, 1, 0.36, 1];

// Cards changing size, and content inside them moving to make room.
export const resize = { duration: 0.36, ease: EASE_OUT };

// Swapping content in place (labels, tabs, panels).
export const swap = {
  initial: { opacity: 0, filter: "blur(4px)" },
  animate: { opacity: 1, filter: "blur(0px)", transition: { duration: 0.2, ease: "easeOut" } },
  exit: { opacity: 0, filter: "blur(4px)", transition: { duration: 0.12, ease: "easeOut" } },
};

// One step of a flow replacing another. transitionEnd clears the filter so it
// does not break a card's backdrop blur at rest.
export const phaseSwap = {
  initial: { opacity: 0, y: 6, filter: "blur(6px)" },
  animate: { opacity: 1, y: 0, filter: "blur(0px)", transition: { duration: 0.32, ease: EASE_OUT }, transitionEnd: { filter: "none" } },
  exit: { opacity: 0, filter: "blur(4px)", transition: { duration: 0.14, ease: "easeOut" } },
};

// Rows in a list (files, links, results). Neighbours slide to close the gap.
export const row = {
  layout: "position",
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, scale: 0.98, transition: { duration: 0.14, ease: "easeOut" } },
  transition: { duration: 0.28, ease: EASE_OUT, layout: resize },
};

// Icons that trade places inside a button.
export const iconSwap = {
  initial: { opacity: 0, scale: 0.25, filter: "blur(4px)" },
  animate: { opacity: 1, scale: 1, filter: "blur(0px)" },
  exit: { opacity: 0, scale: 0.25, filter: "blur(4px)" },
  transition: { type: "spring", duration: 0.3, bounce: 0 },
};

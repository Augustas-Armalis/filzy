// Full screen on an upright iPhone is the stage turned by a quarter (movie.css),
// so fingers move along the other axis there.
export const isTurned = (node) => Boolean(node?.closest(".af-stage.is-immersive")) && window.matchMedia("(orientation: portrait) and (max-width: 720px)").matches;
export const turnDrag = (turned, dx, dy) => (turned ? { dx: dy, dy: -dx } : { dx, dy });

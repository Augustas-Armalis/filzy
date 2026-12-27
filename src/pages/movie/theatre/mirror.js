/*
  The floor mirrors the film while it plays. This page may not read another
  site's video, but Chrome lets a backdrop filter move the pixels under it: one
  sheet hangs from the top of the picture down to the end of its mirror image,
  and the filter copies the upper half, flipped, into the lower half. The picture
  never leaves the browser and the page never sees it.
*/
export const LIVE = typeof navigator !== "undefined" && /Chrome\/\d/.test(navigator.userAgent);
// The film's own light on the whole hall needs only a blur, which nearly every browser has.
export const RAYS = typeof CSS !== "undefined" && Boolean(CSS.supports?.("backdrop-filter", "blur(2px)") || CSS.supports?.("-webkit-backdrop-filter", "blur(2px)"));
const SVG = "http://www.w3.org/2000/svg";
export const FILTER = "af-floor-mirror";

// Where row "y" of the sheet reads from, once the picture is shifted down half
// a sheet. Kept between -0.5 and 0.5 sheets, which is all a filter can hold.
export const shiftAt = (y) => Math.max(-0.5, Math.min(0.5, 1.5 - 2 * y));

function map() {
  const canvas = document.createElement("canvas");
  canvas.width = 2;
  canvas.height = 512;
  const context = canvas.getContext("2d");
  const image = context.createImageData(2, 512);
  for (let row = 0; row < 512; row += 1) {
    const value = Math.round((shiftAt((row + 0.5) / 512) + 0.5) * 255);
    for (let column = 0; column < 2; column += 1) image.data.set([128, value, 0, 255], (row * 2 + column) * 4);
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

export function createMirror() {
  const make = (name, values, parent) => { const node = document.createElementNS(SVG, name); Object.entries(values).forEach(([key, value]) => node.setAttribute(key, value)); parent.append(node); return node; };
  const root = document.createElementNS(SVG, "svg");
  root.setAttribute("width", 0); root.setAttribute("height", 0); root.setAttribute("aria-hidden", "true");
  root.style.position = "absolute";
  const filter = make("filter", { id: FILTER, x: 0, y: 0, width: 1, height: 1, primitiveUnits: "userSpaceOnUse", "color-interpolation-filters": "sRGB" }, root);
  const image = make("feImage", { href: map(), x: 0, y: 0, preserveAspectRatio: "none", result: "map" }, filter);
  const offset = make("feOffset", { in: "SourceGraphic", dx: 0, result: "low" }, filter);
  const move = make("feDisplacementMap", { in: "low", in2: "map", xChannelSelector: "R", yChannelSelector: "G" }, filter);
  document.body.append(root);
  let was = "";
  return {
    size(width, height) {
      const now = `${width}:${height}`;
      if (now === was) return;
      was = now;
      image.setAttribute("width", width); image.setAttribute("height", height);
      offset.setAttribute("dy", height / 2);
      move.setAttribute("scale", height);
    },
    remove() { root.remove(); },
  };
}

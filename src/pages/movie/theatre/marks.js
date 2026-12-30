/*
  The signs on real buttons: drawn on a canvas, 24 units wide like the icons on the page.
*/
const LINES = {
  play: { fill: "M7 4.5v15a.8.8 0 0 0 1.2.7l12-7.5a.8.8 0 0 0 0-1.4l-12-7.5A.8.8 0 0 0 7 4.5z" },
  pause: { fill: "M7 4h3a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM14 4h3a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z" },
  back: { line: "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5", small: "10" },
  ahead: { line: "M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8M21 3v5h-5", small: "10" },
  before: { line: "M19 20 9 12l10-8zM5 19V5" },
  next: { line: "M5 4l10 8-10 8zM19 5v14" },
  sound: { line: "M11 5 6 9H3v6h3l5 4zM16 9a5 5 0 0 1 0 6M19.4 18.4a9 9 0 0 0 0-12.8" },
  mute: { line: "M11 5 6 9H3v6h3l5 4zM22 9l-6 6M16 9l6 6" },
  words: { line: "M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM7 15h4M15 15h2M7 11h2M13 11h4" },
  lamp: { line: "M12 2v5M5 15a7 7 0 0 1 14 0zM9.2 15a3 3 0 0 0 5.6 0" },
  gear: { line: "M4 7h9M17 7h3M4 17h3M11 17h9M15 4.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4zM9 14.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z" },
  booth: { line: "M5 7 3 5M9 6V3M13 7l2-2M9 10a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM11.8 12H20a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h2.2M16 16h2" },
  full: { line: "M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3" },
  hall: { line: "M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" },
  boom: { line: "M2 10v3M6 6v11M10 3v18M14 8v7M18 5v13M22 10v3" },
};
const FONT = '-apple-system, "Inter", "Helvetica Neue", Arial, sans-serif';
export const font = (size, weight = 600) => `${weight} ${size}px ${FONT}`;

export function mark(ctx, name, x, y, size, color, weight = 1.9) {
  const { line, fill, small } = LINES[name];
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2); ctx.scale(size / 24, size / 24);
  ctx.fillStyle = color; ctx.strokeStyle = color; ctx.lineWidth = weight; ctx.lineCap = "round"; ctx.lineJoin = "round";
  if (fill) ctx.fill(new Path2D(fill)); else ctx.stroke(new Path2D(line));
  if (small) { ctx.font = font(7.4, 700); ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(small, 12, 12.7); }
  ctx.restore();
}

export function word(ctx, text, x, y, size, color, { align = "center", weight = 600, most } = {}) {
  ctx.font = font(size, weight); ctx.textAlign = align; ctx.textBaseline = "middle"; ctx.fillStyle = color;
  let short = String(text);
  if (most) while (short.length > 2 && ctx.measureText(short).width > most) short = `${short.slice(0, -2).trimEnd()}…`;
  ctx.fillText(short, x, y);
}

export function slab(ctx, x, y, width, height, radius, color) {
  ctx.beginPath(); ctx.roundRect(x, y, width, height, radius); ctx.fillStyle = color; ctx.fill();
}

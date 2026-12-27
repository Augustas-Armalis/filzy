import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter } from "three";

/*
  Sixteen silly faces, drawn here line by line, and what else makes a friend look
  like nobody else: skin, shirt and something on the head. One number holds it all.
*/
export const HATS = 12;
const SKINS = [[0.72, 0.45, 0.31], [0.55, 0.3, 0.18], [0.3, 0.15, 0.085], [0.82, 0.58, 0.43], [0.12, 0.058, 0.035], [0.64, 0.38, 0.22], [0.78, 0.5, 0.38], [0.9, 0.6, 0.06], [0.27, 0.55, 0.14], [0.42, 0.22, 0.12]];
const SHIRTS = [[0.62, 0.05, 0.05], [0.04, 0.16, 0.55], [0.8, 0.42, 0.03], [0.03, 0.32, 0.17], [0.36, 0.08, 0.5], [0.68, 0.66, 0.6], [0.8, 0.13, 0.32], [0.03, 0.36, 0.45], [0.05, 0.05, 0.06]];
const HAIRS = [[0.02, 0.014, 0.01], [0.09, 0.04, 0.015], [0.5, 0.33, 0.08], [0.4, 0.07, 0.02], [0.55, 0.55, 0.52], [0.03, 0.2, 0.6], [0.7, 0.08, 0.36], [0.05, 0.4, 0.2]];
const css = (tone) => `rgb(${tone.map((value) => Math.round(value ** (1 / 2.2) * 255)).join(" ")})`;
export function lookOf(seed) {
  const skin = SKINS[(seed >> 4) % SKINS.length];
  const shirt = SHIRTS[(seed >> 8) % SHIRTS.length];
  const hair = HAIRS[(seed >> 17) % HAIRS.length];
  return { face: seed % 16, hat: (seed >> 13) % HATS, skin, shirt, hair, skinCss: css(skin), shirtCss: css(shirt) };
}

const TAU = Math.PI * 2;
// A pen for one face. The face is 256 wide, its middle at 128, 128.
function pen(c) {
  const path = (color, line, draw) => { c.beginPath(); draw(); if (line) { c.lineWidth = line; c.strokeStyle = color; c.stroke(); } else { c.fillStyle = color; c.fill(); } };
  const tools = {
    dot: (x, y, r, color = "#111", ry = r, tilt = 0) => path(color, 0, () => c.ellipse(x, y, r, ry, tilt, 0, TAU)),
    ring: (x, y, r, color = "#111", line = 5, ry = r) => path(color, line, () => c.ellipse(x, y, r, ry, 0, 0, TAU)),
    line: (points, color = "#111", line = 7) => path(color, line, () => points.forEach(([x, y], index) => (index ? c.lineTo(x, y) : c.moveTo(x, y)))),
    bend: (a, b, d, color = "#111", line = 7) => path(color, line, () => { c.moveTo(...a); c.quadraticCurveTo(...b, ...d); }),
    shape: (color, draw) => path(color, 0, () => { draw(c); c.closePath(); }),
    eye: (x, y, r, dx = 0, dy = 0, pupil = 0.45) => { tools.dot(x, y, r, "#fff"); tools.ring(x, y, r, "#111", 4); tools.dot(x + dx, y + dy, r * pupil); tools.dot(x + dx + r * 0.14, y + dy - r * 0.16, r * 0.13, "#fff"); },
    teeth: (x, y, w, h, count) => { tools.shape("#fff", () => c.roundRect(x, y, w, h, h * 0.34)); for (let i = 1; i < count; i += 1) tools.line([[x + (w * i) / count, y + 3], [x + (w * i) / count, y + h - 3]], "#222", 3); path("#111", 5, () => c.roundRect(x, y, w, h, h * 0.34)); },
    drop: (x, y, r, color = "#67c8ff") => tools.shape(color, () => { c.moveTo(x, y - r * 1.9); c.quadraticCurveTo(x + r * 1.5, y + r * 0.4, x, y + r); c.quadraticCurveTo(x - r * 1.5, y + r * 0.4, x, y - r * 1.9); }),
  };
  return tools;
}

const FACES = [
  // Too happy.
  (p) => { p.eye(88, 104, 30, 3, 4, 0.3); p.eye(168, 104, 30, -3, 4, 0.3); p.teeth(66, 150, 124, 44, 7); p.bend([60, 60], [88, 44], [112, 62]); p.bend([144, 62], [168, 44], [196, 60]); },
  // Nobody home.
  (p) => { p.eye(84, 104, 34, -13, -9); p.eye(172, 108, 26, 11, 8); p.bend([76, 162], [128, 206], [186, 154], "#111", 8); p.shape("#ef6480", (c) => { c.moveTo(134, 180); c.quadraticCurveTo(132, 228, 154, 226); c.quadraticCurveTo(178, 222, 168, 170); }); p.line([[151, 182], [154, 212]], "#a8304a", 4); },
  // Done with this film.
  (p) => { for (const x of [86, 170]) { p.eye(x, 112, 25, 0, 5, 0.5); p.shape("#0000003a", (c) => c.rect(x - 28, 84, 56, 24)); p.line([[x - 30, 109], [x + 30, 109]], "#111", 8); } p.line([[92, 176], [164, 176]], "#111", 8); },
  // Knows the ending.
  (p) => { p.eye(88, 108, 22, 9, 0, 0.5); p.eye(168, 106, 26, 11, 0, 0.45); p.line([[60, 87], [114, 91]], "#111", 9); p.bend([142, 72], [172, 44], [200, 66], "#111", 9); p.bend([96, 176], [146, 190], [186, 152], "#111", 8); p.bend([180, 144], [192, 150], [192, 162], "#111", 6); },
  // Crying with laughter.
  (p) => { p.bend([56, 112], [84, 78], [112, 112], "#111", 9); p.bend([144, 112], [172, 78], [200, 112], "#111", 9); p.shape("#3b0d12", (c) => { c.moveTo(66, 140); c.quadraticCurveTo(128, 128, 190, 140); c.quadraticCurveTo(184, 218, 128, 218); c.quadraticCurveTo(72, 218, 66, 140); }); p.dot(128, 200, 30, "#ef6480", 15); p.shape("#fff", (c) => { c.moveTo(76, 141); c.quadraticCurveTo(128, 131, 180, 141); c.lineTo(174, 156); c.quadraticCurveTo(128, 150, 82, 156); }); p.drop(46, 138, 14); p.drop(210, 138, 14); },
  // Did you see that.
  (p) => { p.eye(84, 98, 36, 0, 0, 0.2); p.eye(172, 98, 36, 0, 0, 0.2); p.dot(128, 186, 24, "#2c070b", 33); p.bend([58, 46], [84, 28], [110, 44], "#111", 8); p.bend([146, 44], [172, 28], [198, 46], "#111", 8); },
  // Shades on, square by square.
  (p) => { p.shape("#0b0b0b", (c) => { for (const [x, y, w, h] of [[34, 84, 188, 13], [46, 97, 74, 13], [58, 110, 56, 13], [70, 123, 32, 12], [136, 97, 74, 13], [142, 110, 56, 13], [154, 123, 32, 12]]) c.rect(x, y, w, h); }); p.shape("#fff", (c) => { for (const [x, y] of [[58, 97], [71, 110], [149, 97], [162, 110]]) c.rect(x, y, 13, 13); }); p.bend([98, 176], [142, 190], [172, 164], "#111", 8); },
  // Looks at you, not at the screen.
  (p) => { p.eye(86, 110, 30, 16, 0, 0.42); p.eye(170, 110, 30, 16, 0, 0.42); p.line([[52, 96], [118, 96]], "#111", 9); p.line([[138, 96], [204, 96]], "#111", 9); p.bend([108, 178], [130, 170], [156, 180], "#111", 7); },
  // Paid to sleep.
  (p) => { p.bend([58, 108], [86, 130], [114, 108], "#111", 8); p.bend([142, 108], [170, 130], [198, 108], "#111", 8); p.dot(132, 174, 19, "#2c070b", 14); p.shape("#9fdcff", (c) => { c.moveTo(142, 180); c.quadraticCurveTo(166, 188, 160, 220); c.quadraticCurveTo(150, 236, 146, 216); c.quadraticCurveTo(148, 196, 138, 186); }); p.bend([64, 76], [86, 66], [106, 76], "#111", 6); p.bend([150, 76], [170, 66], [192, 76], "#111", 6); },
  // One tooth and proud.
  (p) => { p.eye(90, 106, 24, 5, -2); p.eye(166, 106, 24, -5, -2); p.shape("#3b0d12", (c) => { c.moveTo(66, 146); c.quadraticCurveTo(128, 172, 190, 146); c.quadraticCurveTo(176, 212, 128, 212); c.quadraticCurveTo(80, 212, 66, 146); }); p.shape("#fff", (c) => c.roundRect(134, 158, 22, 28, 4)); p.dot(56, 152, 13, "#ff5a5a66"); p.dot(200, 152, 13, "#ff5a5a66"); },
  // In love with the lead.
  (p) => { const heart = (x, y, r) => p.shape("#f0193c", (c) => { c.moveTo(x, y + r); c.bezierCurveTo(x - r * 1.9, y - r * 0.3, x - r * 0.8, y - r * 1.4, x, y - r * 0.42); c.bezierCurveTo(x + r * 0.8, y - r * 1.4, x + r * 1.9, y - r * 0.3, x, y + r); }); heart(84, 104, 30); heart(172, 104, 30); p.bend([84, 162], [128, 206], [172, 162], "#111", 9); },
  // Somebody opened their phone.
  (p) => { p.eye(88, 114, 25, 5, 2, 0.32); p.eye(168, 114, 25, -5, 2, 0.32); p.line([[52, 72], [116, 98]], "#111", 13); p.line([[204, 72], [140, 98]], "#111", 13); p.teeth(82, 160, 92, 32, 6); p.line([[192, 50], [210, 44]], "#d31f1f", 7); p.line([[200, 34], [198, 56]], "#d31f1f", 7); },
  // Waiting for a kiss.
  (p) => { p.bend([58, 106], [86, 126], [114, 104], "#111", 8); p.eye(170, 108, 25, -3, 0); for (const [x, y] of [[60, 116], [74, 123], [90, 124]]) p.line([[x, y], [x - 5, y + 12]], "#111", 5); p.dot(134, 172, 24, "#d92549", 12); p.dot(134, 188, 20, "#d92549", 11); p.line([[114, 180], [154, 180]], "#7b0e25", 4); },
  // Read the book first.
  (p) => { p.eye(88, 108, 21, 3, 2); p.eye(168, 108, 25, 3, 2); p.ring(168, 108, 38, "#d8a520", 7); p.line([[204, 122], [218, 200]], "#d8a520", 4); p.shape("#241408", (c) => { c.moveTo(128, 154); c.quadraticCurveTo(84, 138, 50, 168); c.quadraticCurveTo(40, 150, 34, 160); c.quadraticCurveTo(54, 204, 128, 172); c.quadraticCurveTo(202, 204, 222, 160); c.quadraticCurveTo(216, 150, 206, 168); c.quadraticCurveTo(172, 138, 128, 154); }); p.line([[108, 200], [148, 200]], "#111", 7); p.line([[64, 78], [108, 72]], "#111", 8); },
  // A cat, probably.
  (p) => { for (const x of [84, 172]) { p.dot(x, 108, 27, "#111", 33); p.dot(x + 9, 95, 10, "#fff"); p.dot(x - 9, 121, 5, "#fff"); } p.shape("#e0506e", (c) => { c.moveTo(118, 148); c.lineTo(138, 148); c.lineTo(128, 160); }); p.bend([128, 160], [124, 184], [98, 174], "#111", 6); p.bend([128, 160], [132, 184], [158, 174], "#111", 6); for (const side of [-1, 1]) for (const up of [-10, 4, 18]) p.line([[128 + side * 62, 156 + up * 0.6], [128 + side * 106, 150 + up * 1.5]], "#111", 4); },
  // This is fine.
  (p) => { p.eye(88, 112, 24, 0, 3, 0.26); p.eye(168, 112, 24, 0, 3, 0.26); p.line([[60, 86], [108, 68]], "#111", 8); p.line([[196, 86], [148, 68]], "#111", 8); p.line([[80, 178], [96, 168], [112, 180], [128, 168], [144, 180], [160, 168], [176, 178]], "#111", 7); p.drop(210, 74, 13); p.drop(46, 110, 10); },
];

function drawFace(c, index, x, y, size) {
  c.save();
  c.translate(x, y); c.scale(size / 256, size / 256);
  c.lineCap = "round"; c.lineJoin = "round";
  FACES[index](pen(c));
  c.restore();
}

export function faceAtlas(size) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d");
  FACES.forEach((_, index) => drawFace(c, index, ((index % 4) * size) / 4, (Math.floor(index / 4) * size) / 4, size / 4));
  const texture = new CanvasTexture(canvas);
  texture.minFilter = LinearMipmapLinearFilter; texture.magFilter = LinearFilter; texture.generateMipmaps = true; texture.anisotropy = 4;
  return texture;
}

// The same face, flat, for the panel.
export function paintPortrait(canvas, look) {
  const { face, skinCss } = lookOf(look);
  const c = canvas.getContext("2d");
  const { width: size } = canvas;
  c.clearRect(0, 0, size, size);
  c.fillStyle = skinCss;
  c.beginPath(); c.arc(size / 2, size / 2, size / 2, 0, TAU); c.fill();
  drawFace(c, face, size * 0.03, size * 0.03, size * 0.94);
}

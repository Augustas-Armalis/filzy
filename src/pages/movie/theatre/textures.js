import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from "three";

/*
  Materials, made on the spot instead of downloaded. Each is a small tile that
  repeats: red and green hold the slope of the surface (its bumps), blue how
  deep a point lies and alpha how worn or shiny it is there.
*/
const SIZE = 256;

function lattice(seed) {
  let state = seed;
  const values = new Float32Array(4096);
  for (let i = 0; i < 4096; i += 1) { state = (state * 1664525 + 1013904223) >>> 0; values[i] = state / 4294967296; }
  return (x, y, around) => values[(((x % around) + around) % around) + (((y % around) + around) % around) * 64 & 4095];
}
// Soft noise that joins up with itself at the edges. u and v run from 0 to 1.
function soft(at, u, v, cells) {
  const x = u * cells; const y = v * cells;
  const i = Math.floor(x); const j = Math.floor(y);
  const f = x - i; const g = y - j;
  const a = f * f * (3 - 2 * f); const b = g * g * (3 - 2 * g);
  const top = at(i, j, cells) * (1 - a) + at(i + 1, j, cells) * a;
  const low = at(i, j + 1, cells) * (1 - a) + at(i + 1, j + 1, cells) * a;
  return top * (1 - b) + low * b;
}
// Distance to the two nearest random points, which is what makes a grain of pebbles.
function pebbles(at, u, v, cells) {
  const x = u * cells; const y = v * cells;
  const i = Math.floor(x); const j = Math.floor(y);
  let first = 9; let second = 9;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const px = i + dx + 0.15 + 0.7 * at(i + dx, j + dy, cells);
      const py = j + dy + 0.15 + 0.7 * at(i + dx + 31, j + dy + 17, cells);
      const far = Math.hypot(px - x, py - y);
      if (far < first) { second = first; first = far; } else if (far < second) second = far;
    }
  }
  return second - first;
}
const step = (from, to, value) => { const t = Math.max(0, Math.min(1, (value - from) / (to - from))); return t * t * (3 - 2 * t); };

const HEIGHTS = {
  leather: (at) => (u, v) => step(0.02, 0.34, pebbles(at, u, v, 30)) * (0.75 + 0.25 * soft(at, u, v, 6)) + 0.22 * soft(at, u, v, 4),
  velvet: (at) => (u, v) => 0.5 * soft(at, u, v, 58) + 0.3 * soft(at, u, v, 23) + 0.35 * soft(at, u, v, 5),
  carpet: (at) => (u, v) => 0.75 * soft(at, u, v, 62) + 0.45 * soft(at, u, v, 31) + 0.2 * soft(at, u, v, 7),
  weave: (at) => (u, v) => {
    const x = u * 32; const y = v * 32;
    const over = (Math.floor(x) + Math.floor(y)) % 2 ? Math.sin((x % 1) * Math.PI) : Math.sin((y % 1) * Math.PI);
    return over * 0.8 + 0.3 * soft(at, u, v, 40) + 0.2 * soft(at, u, v, 6);
  },
  wood: (at) => (u, v) => {
    const bend = soft(at, u, v, 3) * 0.12;
    const grain = soft(at, u + bend, v * 0.125, 32) * 0.6 + soft(at, u + bend, v * 0.0625, 61) * 0.4;
    return grain + 0.35 * step(0.62, 0.8, soft(at, u, v * 0.0625, 58));
  },
  plaster: (at) => (u, v) => 0.5 * soft(at, u, v, 8) + 0.3 * soft(at, u, v, 19) + 0.2 * soft(at, u, v, 47),
};
const STEEP = { leather: 2.4, velvet: 1.6, carpet: 3.2, weave: 2, wood: 1, plaster: 1.2 };

export function material(kind) {
  const height = HEIGHTS[kind](lattice(kind.length * 7919 + 13));
  const field = new Float32Array(SIZE * SIZE);
  let low = Infinity; let high = -Infinity;
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const value = height(x / SIZE, y / SIZE);
      field[y * SIZE + x] = value;
      if (value < low) low = value;
      if (value > high) high = value;
    }
  }
  const data = new Uint8Array(SIZE * SIZE * 4);
  const read = (x, y) => (field[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)] - low) / (high - low);
  const byte = (value) => Math.max(0, Math.min(255, Math.round(value * 255)));
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const i = (y * SIZE + x) * 4;
      const here = read(x, y);
      data[i] = byte(0.5 + (read(x - 1, y) - read(x + 1, y)) * STEEP[kind] * 0.5);
      data[i + 1] = byte(0.5 + (read(x, y - 1) - read(x, y + 1)) * STEEP[kind] * 0.5);
      data[i + 2] = byte(here);
      data[i + 3] = byte(0.6 + 0.4 * here);
    }
  }
  const texture = new DataTexture(data, SIZE, SIZE, RGBAFormat);
  texture.wrapS = RepeatWrapping; texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter; texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/*
  Where light cannot reach the floor: a drawing of the hall from above with a soft
  dark patch under every seat. It is what makes the seats stand on the floor.
*/
export function floorShade({ width, depth, spots, spread }) {
  const canvas = document.createElement("canvas");
  canvas.width = 1024; canvas.height = 1024;
  const pen = canvas.getContext("2d");
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, 1024, 1024);
  const sx = 1024 / width; const sy = 1024 / depth;
  const dab = document.createElement("canvas");
  dab.width = 64; dab.height = 64;
  const brush = dab.getContext("2d");
  const fade = brush.createRadialGradient(32, 32, 4, 32, 32, 32);
  fade.addColorStop(0, "rgba(0,0,0,0.92)"); fade.addColorStop(0.45, "rgba(0,0,0,0.7)"); fade.addColorStop(1, "rgba(0,0,0,0)");
  brush.fillStyle = fade; brush.fillRect(0, 0, 64, 64);
  spots.forEach(({ x, z }) => pen.drawImage(dab, (x + width / 2 - spread) * sx, (z - spread * 0.92) * sy, spread * 2 * sx, spread * 1.8 * sy));
  // The edges of the hall are darker too.
  for (const [x0, y0, x1, y1, w, h] of [[0, 0, 60, 0, 60, 1024], [1024, 0, 964, 0, -60, 1024], [0, 1024, 0, 960, 1024, -64]]) {
    const edge = pen.createLinearGradient(x0, y0, x1, y1);
    edge.addColorStop(0, "rgba(0,0,0,0.7)"); edge.addColorStop(1, "rgba(0,0,0,0)");
    pen.fillStyle = edge; pen.fillRect(x0, y0, w, h);
  }
  const texture = new CanvasTexture(canvas);
  texture.flipY = false;
  texture.anisotropy = 4;
  return texture;
}

// Row letters, as they are painted on the floor beside the aisles.
export function letters(count) {
  const canvas = document.createElement("canvas");
  canvas.width = 1024; canvas.height = 64;
  const pen = canvas.getContext("2d");
  pen.fillStyle = "#fff";
  pen.font = "600 52px Inter, system-ui, sans-serif";
  pen.textAlign = "center"; pen.textBaseline = "middle";
  for (let i = 0; i < count; i += 1) pen.fillText(String.fromCharCode(65 + i), i * 64 + 32, 35);
  const texture = new CanvasTexture(canvas);
  texture.anisotropy = 8;
  return texture;
}

export function exitSign() {
  const canvas = document.createElement("canvas");
  canvas.width = 256; canvas.height = 96;
  const pen = canvas.getContext("2d");
  pen.fillStyle = "#04331a"; pen.fillRect(0, 0, 256, 96);
  pen.fillStyle = "#c9ffe0";
  pen.font = "700 60px Inter, system-ui, sans-serif";
  pen.textAlign = "center"; pen.textBaseline = "middle";
  pen.fillText("EXIT", 128, 52);
  return new CanvasTexture(canvas);
}

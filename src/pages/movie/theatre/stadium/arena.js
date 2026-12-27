import { BoxGeometry, BufferAttribute, BufferGeometry, CircleGeometry, CylinderGeometry, CanvasTexture, Group, Mesh, PlaneGeometry, Points, SphereGeometry, BackSide, NoBlending } from "three";
import { exitSign } from "@/pages/movie/theatre/textures";
import { BOWL, CURTAIN, DANCER, EDGE, FIELD, GRAND, LOBBY, PASSAGE, SCREEN, standAt } from "@/pages/movie/theatre/stadium/doors";
import { ADD, join, paint, Quads, shade, solid } from "@/pages/movie/theatre/stadium/glow";

/* Everything that stands still: the passage, the stadium, the stage and its screen. */
export const DECK = DANCER.y;
const CUBE = { y: 37, z: BOWL.z + 14 };
const NARROW = BOWL.narrow;
// The stands run round to both sides of the big screen.
const ROUND = 2.42;
const GAP = 0.0264;
const spot = (out, turn, y) => [Math.sin(turn) * out * NARROW, y, BOWL.z + Math.cos(turn) * out * BOWL.long];
const box = (w, h, d, x, y, z, tint, shine) => paint(new BoxGeometry(w, h, d).translate(x, y, z), tint, shine);

function stands(glow, light) {
  const quads = new Quads();
  const cuts = light ? 26 : 46;
  const turns = [...Array.from({ length: cuts + 1 }, (_, i) => -ROUND + ((ROUND - GAP) * i) / cuts), ...Array.from({ length: cuts + 1 }, (_, i) => GAP + ((ROUND - GAP) * i) / cuts)];
  const gray = [0.2, 0.19, 0.24];
  const ring = (from, to, low, high, tint, { shine = 0, skip = false } = {}) => {
    for (let i = 0; i < turns.length - 1; i += 1) {
      if (skip && i === cuts) continue;
      const [a, b] = [turns[i], turns[i + 1]];
      quads.add(spot(from, a, low), spot(from, b, low), spot(to, b, high), spot(to, a, high), tint, shine);
    }
  };
  // Two long slopes. The crowd stands on them, so nobody sees that they have no steps.
  const slope = (from, to, cutsOut, low, options) => { for (let i = 0; i < cutsOut; i += 1) { const [a, b] = [from + ((to - from) * i) / cutsOut, from + ((to - from) * (i + 1)) / cutsOut]; ring(a, b, i ? standAt(a) : low, standAt(b - 0.001), gray.map((value) => value * 0.7), typeof options === "function" ? options(b) : {}); } };
  ring(58, 58, FIELD, -8, gray.map((value) => value * 0.5));
  slope(58, 78, 10, -8, (to) => ({ skip: to > 72 }));
  ring(78, 82, 3.3, 3.3, gray);
  ring(82, 82, 3.3, 8, [0.1, 0.09, 0.13]);
  // The upper tier hangs over the walkway.
  ring(80, 80, 6.2, 8.9, [0.06, 0.05, 0.08]);
  ring(80, 82, 8.9, 8.9, gray);
  ring(82, 80, 6.2, 6.2, [0.1, 0.09, 0.13]);
  slope(82, 120, light ? 6 : 12, 8);
  // The roof over the upper tier, seen from below.
  ring(124, 100, 44, 50, [0.05, 0.045, 0.07]);
  ring(100, 100, 48.6, 51, [0.12, 0.1, 0.15]);
  ring(120, 124, 34, 44, [0.04, 0.035, 0.06]);
  return quads.mesh(solid(glow));
}

// Ribbons of light round the stands, full of running colour.
function ribbons(glow) {
  const quads = new Quads();
  const cuts = 60;
  const run = (out, low, high, row) => {
    for (let i = 0; i < cuts; i += 1) {
      const [a, b] = [-ROUND + (2 * ROUND * i) / cuts, -ROUND + (2 * ROUND * (i + 1)) / cuts];
      quads.add(spot(out, a, low), spot(out, b, low), spot(out, b, high), spot(out, a, high), [row, 0, 0], 0, [a * out * 0.5, 0, b * out * 0.5, 1]);
    }
  };
  run(79.94, 6.9, 8.3, 0);
  run(99.9, 49.2, 50.3, 1);
  // And along the front of the stage.
  const z = EDGE + 0.1;
  quads.add([-38, FIELD + 0.5, z], [38, FIELD + 0.5, z], [38, DECK - 0.3, z], [-38, DECK - 0.3, z], [2, 0, 0], 0, [-19, 0, 19, 1]);
  // Tall columns of light on both sides of the big screen.
  for (const side of [-1, 1]) quads.add([side * 40 - 4.4, -4, SCREEN.z + 3], [side * 40 + 4.4, -4, SCREEN.z + 3], [side * 40 + 4.4, 35, SCREEN.z + 3], [side * 40 - 4.4, 35, SCREEN.z + 3], [2, 0, 0], 0, [0, 0, 5, 4]);
  // The cube that hangs over the middle of every arena, with the music on it.
  const [cx, cy, low, high] = [11, 7.5, CUBE.y - 5, CUBE.y + 5];
  for (const [p, q] of [[[-cx, cy], [cx, cy]], [[cx, cy], [cx, -cy]], [[cx, -cy], [-cx, -cy]], [[-cx, -cy], [-cx, cy]]]) {
    const far = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const [from, to] = [p, q].map(([x, y]) => [x, CUBE.z + y]);
    quads.add([from[0], low, from[1]], [to[0], low, to[1]], [to[0], high, to[1]], [from[0], high, from[1]], [3, 0, 0], 0, [0, 0, far, 1]);
    quads.add([from[0], low - 1.7, from[1]], [to[0], low - 1.7, to[1]], [to[0], low - 0.5, to[1]], [from[0], low - 0.5, from[1]], [1, 0, 0], 0, [0, 0, far * 0.5, 1]);
  }
  return quads.mesh(shade(glow, {
    vertex: "attribute vec4 tint; varying vec2 vUv; varying float vRow; varying vec3 vAt; void main() { vUv = uv; vRow = tint.x; vAt = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragment: `varying vec2 vUv; varying float vRow; varying vec3 vAt;
      void main() {
        float go = uBeat * 0.5 * (1.0 - 0.8 * uStill);
        vec2 cell = vec2(vUv.x * 4.0, vUv.y * (vRow > 1.5 ? 12.0 : 8.0));
        vec2 dot_ = fract(cell * 2.0) - 0.5;
        float lamp = smoothstep(0.5, 0.2, length(dot_));
        float band = 0.5 + 0.5 * sin(vUv.x * 0.42 - go * 3.1416 + (vRow > 1.5 ? abs(vUv.y - 0.5) * 5.0 : vUv.y * 1.5));
        vec3 color = mix(uColors[0], uColors[1], smoothstep(0.2, 0.8, band));
        color = mix(color, uColors[2], smoothstep(0.86, 1.0, sin(vUv.x * 0.17 + go * 2.0) * 0.5 + 0.5));
        if (vRow > 2.5) {
          // Bars that jump with the song.
          float n = floor(vUv.x * 1.1); float beat = uBeat * mix(1.0, 0.2, uStill);
          float tall = 0.16 + 0.5 * hash(n + floor(beat) * 3.1) * exp(-fract(beat) * 1.8) + 0.24 * (0.5 + 0.5 * sin(n * 0.9 + beat * 1.57));
          vec2 led = vec2(fract(vUv.x * 1.1), fract(vUv.y * 16.0));
          float bar = step(floor(vUv.y * 16.0) / 16.0, tall) * step(0.14, led.x) * step(led.x, 0.86) * step(0.2, led.y);
          gl_FragColor = vec4(finish((mix(uColors[1], uColors[0], vUv.y * 1.4) * (bar * 1.5 + 0.05)) * party(vAt) + 0.004), 1.0); return;
        }
        gl_FragColor = vec4(finish(color * (0.25 + 1.1 * band * band) * mix(1.0, lamp * 2.2, 0.55) * party(vAt)), 1.0);
      }`,
  }));
}

function field(glow) {
  const ground = new Mesh(new CircleGeometry(60, 64).rotateX(-Math.PI / 2).scale(NARROW, 1, BOWL.long).translate(0, FIELD, BOWL.z), shade(glow, {
    vertex: "varying vec3 vAt; void main() { vAt = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragment: "varying vec3 vAt; void main() { float seam = smoothstep(0.02, 0.05, abs(fract(vAt.x) - 0.5)) * smoothstep(0.02, 0.05, abs(fract(vAt.z) - 0.5)); gl_FragColor = vec4(finish(vec3(0.13, 0.12, 0.16) * (0.6 + 0.4 * seam) * lit(vAt, vec3(0.0, 1.0, 0.0))), 1.0); }",
  }));
  return ground;
}

/*
  The roof: dark panels on long beams, lamps all over it, and black drapes from it
  behind the stage. Closed all round, like a proper arena.
*/
function roof(glow, light) {
  const quads = new Quads();
  const cuts = light ? 40 : 72;
  const high = (out) => 66 - 22 * (out / 124) ** 2;
  const round = (from, to, a, b, kind) => {
    for (let i = 0; i < cuts; i += 1) {
      const [p, q] = [(i / cuts) * Math.PI * 2, ((i + 1) / cuts) * Math.PI * 2];
      quads.add(spot(from, p, a), spot(from, q, a), spot(to, q, b), spot(to, p, b), [kind, 0, 0]);
    }
  };
  const steps = [0.01, 25, 50, 75, 100, 124];
  for (let i = 0; i < 5; i += 1) round(steps[i], steps[i + 1], high(steps[i]), high(steps[i + 1]), 0);
  round(124, 124, FIELD, 44.1, 1);
  const z = SCREEN.z - 7;
  quads.add([-112, FIELD, z], [112, FIELD, z], [112, 64, z], [-112, 64, z], [2, 0, 0]);
  return quads.mesh(shade(glow, {
    bothSides: true,
    vertex: "attribute vec4 tint; varying vec3 vAt; varying float vKind; void main() { vAt = position; vKind = tint.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragment: `varying vec3 vAt; varying float vKind;
      void main() {
        float on = party(vAt); float far = distance(cameraPosition, vAt);
        vec3 color;
        if (vKind > 0.5) {
          // Drapes in folds, lit from the floor.
          float fold = vKind > 1.5 ? 0.5 + 0.5 * sin(vAt.x * 1.9 + sin(vAt.x * 0.31) * 2.0) : 0.6;
          float wash = exp(-(vAt.y + 10.0) * 0.055);
          color = (vec3(0.006, 0.005, 0.01) + mix(uColors[0], uColors[1], 0.5 + 0.5 * sin(vAt.x * 0.06 + uBeat * 0.4)) * wash * on * 0.22) * (0.35 + 0.65 * fold);
        } else {
          vec2 p = vec2(vAt.x, vAt.z - ${BOWL.z.toFixed(1)});
          float soft = clamp(far * 0.004, 0.03, 0.6);
          // Big beams across, thin ones along, and what stands crooked between them.
          float across = abs(fract(p.y / 13.0) - 0.5) * 13.0; float along = abs(fract(p.x / 6.5) - 0.5) * 6.5;
          float beam = 1.0 - smoothstep(0.55, 0.55 + soft, across); float thin = 1.0 - smoothstep(0.14, 0.14 + soft, along);
          float web = (1.0 - smoothstep(0.0, 0.12 + soft * 0.5, abs(across - 0.9 - 1.3 * abs(fract(p.x / 2.6) - 0.5)))) * 0.6;
          float steel = max(beam, max(thin * 0.6, web));
          vec3 wash = mix(uColors[0], uColors[2], 0.5 + 0.5 * sin(p.y * 0.035 - uBeat * 0.35)) * (0.045 + 0.035 * uPulse) + 0.012;
          color = vec3(0.008, 0.008, 0.014) + (0.25 + 1.5 * steel) * (wash * on + vec3(0.004, 0.004, 0.008));
          // A lamp where they cross. One after the other they run with the music.
          vec2 at = vec2(along, across); float id = hash2(floor(p / vec2(6.5, 13.0)));
          float run = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(length(p / vec2(1.0, 1.5)) * 0.14 - uBeat * 1.5708 * (1.0 - 0.8 * uStill)), 4.0);
          float lamp = smoothstep(0.42 + soft * 0.6, 0.12, length(at));
          color += mix(vec3(1.0, 0.85, 0.65), paletteOf(id * 3.0) * 1.3, 0.55) * lamp * run * on * 1.4;
        }
        gl_FragColor = vec4(finish(color), 1.0);
      }`,
  }));
}

function stage(glow) {
  const group = new Group();
  const black = [0.05, 0.05, 0.06];
  const parts = [
    box(76, DECK - FIELD - 0.02, 27, 0, (DECK + FIELD) / 2 - 0.02, EDGE - 13.5, black),
    paint(new CylinderGeometry(9, 9.4, DECK - FIELD - 0.02, 40).translate(0, (DECK + FIELD) / 2 - 0.02, DANCER.z), black),
    box(9, DECK - FIELD - 0.02, 8, 0, (DECK + FIELD) / 2 - 0.02, EDGE + 2, black),
  ];
  // The frame of the big screen, the towers beside it and the trusses that carry the lamps.
  const [w, h, m] = [SCREEN.width / 2, SCREEN.height / 2, SCREEN.middle];
  const steel = [0.14, 0.14, 0.17];
  parts.push(box(w * 2 + 4, 2, 2, 0, m + h + 1, SCREEN.z, steel), box(w * 2 + 4, 2, 2, 0, m - h - 1, SCREEN.z, steel));
  for (const side of [-1, 1]) {
    parts.push(box(2, h * 2, 2, side * (w + 1), m, SCREEN.z, steel));
    for (const [x, z] of [[47, EDGE - 18], [52, EDGE - 18], [47, EDGE - 23], [52, EDGE - 23]]) parts.push(box(0.5, 62, 0.5, side * x, 20, z, steel));
    for (let y = -8; y < 50; y += 5) { parts.push(box(5, 0.35, 0.35, side * 49.5, y, EDGE - 18, steel), paint(new BoxGeometry(0.28, 7, 0.28).rotateZ(side * 0.785).translate(side * 49.5, y + 2.5, EDGE - 18), steel)); }
    // Line arrays: speakers hung in a curve.
    for (let i = 0; i < 13; i += 1) {
      const lean = i * 0.045;
      parts.push(paint(new BoxGeometry(5.4, 1.7, 3).rotateX(lean).translate(side * 49.5, 42 - i * 1.85, EDGE - 14 + i * i * 0.022), [0.035, 0.035, 0.04]));
      parts.push(paint(new BoxGeometry(4.6, 1.1, 0.1).rotateX(lean).translate(side * 49.5, 42 - i * 1.85, EDGE - 12.42 + i * i * 0.022), [0.1, 0.1, 0.115]));
    }
    // Bass bins on the floor.
    for (let i = 0; i < 6; i += 1) for (let j = 0; j < 2; j += 1) {
      const [x, y] = [side * (42 + (i % 3) * 4.2), FIELD + 1.9 + j * 3.8];
      if (i > 2) continue;
      parts.push(box(4, 3.6, 3, x, y, EDGE - 6, [0.04, 0.04, 0.045]), paint(new CylinderGeometry(1.45, 1.1, 0.3, 24).rotateX(Math.PI / 2).translate(x, y, EDGE - 4.4), [0.12, 0.12, 0.13]));
    }
  }
  for (const [y, z] of [[49, EDGE - 20], [46, EDGE - 2]]) {
    for (const [dy, dz] of [[0, 0], [2, 0], [1, 1.7]]) parts.push(box(108, 0.35, 0.35, 0, y + dy, z + dz, steel));
    for (let x = -52; x <= 52; x += 4) parts.push(paint(new BoxGeometry(0.22, 2.9, 0.22).rotateZ(((x / 4) % 2 ? 1 : -1) * 0.8).translate(x, y + 1, z), steel));
  }
  // The cube over the middle, its cables, and the walkway above it.
  parts.push(box(21.6, 11.4, 14.6, 0, CUBE.y - 0.2, CUBE.z, black), box(23, 0.5, 16, 0, CUBE.y + 5.6, CUBE.z, steel), box(23, 0.4, 16, 0, CUBE.y - 6.9, CUBE.z, steel));
  for (const x of [-9, 9]) for (const dz of [-6, 6]) parts.push(box(0.16, 24, 0.16, x, CUBE.y + 17, CUBE.z + dz, steel));
  group.add(new Mesh(join(parts), solid(glow)));

  // A floor of light, tiles that change on the beat.
  const top = [new PlaneGeometry(76, 27).rotateX(-Math.PI / 2).translate(0, DECK, EDGE - 13.5), new CircleGeometry(9, 40).rotateX(-Math.PI / 2).translate(0, DECK, DANCER.z), new PlaneGeometry(9, 4).rotateX(-Math.PI / 2).translate(0, DECK + 0.004, EDGE - 0.5)];
  group.add(new Mesh(join(top), shade(glow, {
    vertex: "varying vec3 vAt; void main() { vAt = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragment: `varying vec3 vAt;
      void main() {
        vec2 cell = vAt.xz / 2.25; vec2 id = floor(cell); vec2 in_ = abs(fract(cell) - 0.5);
        float beat = floor(uBeat); float part_ = fract(uBeat);
        float a = hash2(id + beat * 1.7); float b = hash2(id + (beat - 1.0) * 1.7);
        float on = mix(smoothstep(0.35, 0.9, b), smoothstep(0.35, 0.9, a), smoothstep(0.0, 0.35, part_));
        on = mix(on, 0.5, uStill);
        float far = length(vAt.xz - vec2(0.0, ${DANCER.z.toFixed(1)}));
        float ring = 0.5 + 0.5 * sin(far * 0.55 - uBeat * 1.5708);
        vec3 color = paletteOf(hash2(id + floor(uBeat / 4.0)) * 3.0) * on * (0.2 + 0.7 * ring);
        float tile = smoothstep(0.5, 0.46, max(in_.x, in_.y));
        // Away from the dancer the floor is quieter, so nobody drowns in it.
        vec3 pool = vec3(0.85, 0.88, 1.0) * uStage * (1.0 - 0.75 * uParty) * smoothstep(6.6, 5.6, far) * (0.55 + 0.45 * tile);
        gl_FragColor = vec4(finish(color * tile * party(vAt) * (0.35 + 0.9 * smoothstep(34.0, 6.0, far)) + pool + vec3(0.012)), 1.0);
      }`,
  })));
  // Bulbs round the screen, the chase light of every old theatre.
  const bulbs = [];
  const across = 56; const down = 32;
  for (let i = 0; i <= across; i += 1) for (const y of [m + h + 1, m - h - 1]) bulbs.push([-w - 1 + ((w + 1) * 2 * i) / across, y, SCREEN.z + 1.15, i]);
  for (let i = 1; i < down; i += 1) for (const side of [-1, 1]) bulbs.push([side * (w + 1), m - h - 1 + ((h + 1) * 2 * i) / down, SCREEN.z + 1.15, i + 20]);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(bulbs.flatMap(([x, y, z]) => [x, y, z])), 3));
  geometry.setAttribute("turn", new BufferAttribute(new Float32Array(bulbs.map((bulb) => bulb[3])), 1));
  const lamps = new Points(geometry, shade(glow, {
    ...ADD,
    vertex: "attribute float turn; uniform float uPixels; varying float vOn; void main() { vec4 at = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * at; float go = mod(turn - floor(uBeat * 2.0 * (1.0 - uStill)), 4.0); vOn = go < 0.5 ? 1.0 : 0.28; gl_PointSize = min(2.6 * uPixels * projectionMatrix[1][1] / -at.z, 200.0); }",
    fragment: "varying float vOn; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; float glow = smoothstep(0.32, 0.2, r) + 0.35 * pow(max(1.0 - r, 0.0), 2.5); gl_FragColor = vec4(vec3(1.0, 0.78, 0.42) * glow * vOn * uParty, 0.0); }",
  }));
  lamps.renderOrder = 6;
  group.add(lamps);
  return group;
}

/*
  The big screen. It shows moving patterns of its own until the video is there,
  then it melts away to nothing, and the page's own frame below the canvas shows.
*/
function screen(glow) {
  const mesh = new Mesh(new PlaneGeometry(SCREEN.width, SCREEN.height).translate(0, SCREEN.middle, SCREEN.z), shade(glow, {
    blending: NoBlending,
    uniforms: { uLive: { value: 0 }, uOn: { value: 0 } },
    vertex: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragment: `varying vec2 vUv; uniform float uLive; uniform float uOn;
      void main() {
        vec2 p = (vUv - 0.5) * vec2(16.0, 9.0);
        float r = length(p); float a = atan(p.y, p.x);
        float rays = smoothstep(-0.1, 0.1, sin(a * 9.0 + uBeat * 0.3927));
        float rings = smoothstep(-0.15, 0.15, sin(r * 2.4 - uBeat * 1.5708));
        vec3 color = mix(uColors[0], uColors[1], rays);
        color = mix(color, uColors[2], rings * 0.65);
        vec2 heart = p * 0.42 / (1.0 + 0.1 * uPulse); heart.y -= 0.12; heart.y -= abs(heart.x) * 0.62;
        color = mix(color, vec3(1.0, 0.93, 0.9), smoothstep(1.02, 0.98, length(heart)));
        vec2 led = fract(vUv * vec2(256.0, 144.0)) - 0.5;
        color *= 0.55 + 0.45 * smoothstep(0.5, 0.25, length(led));
        // The song was filmed in 4:3. Beside it the pattern goes on, instead of black bars.
        float side = abs(vUv.x - 0.5);
        float live = uLive * step(side, 0.3735);
        float seam = smoothstep(0.004, 0.0, abs(side - 0.378)) * uLive;
        // It comes on from the middle outwards, like an old television.
        float open_ = smoothstep(0.0, 0.08, uOn * 0.6 - abs(vUv.y - 0.5)) * step(0.001, uOn);
        live *= open_;
        vec3 off = vec3(0.006, 0.006, 0.01) * (0.5 + 0.5 * smoothstep(0.5, 0.25, length(led)));
        vec3 line = vec3(0.8, 0.9, 1.0) * smoothstep(0.03, 0.0, abs(abs(vUv.y - 0.5) - uOn * 0.6)) * step(0.001, uOn) * step(uOn, 0.95);
        gl_FragColor = vec4((mix(finish(off), finish(color * 0.7) * (1.0 - seam), open_) + line) * (1.0 - live), 1.0 - live);
      }`,
  }));
  mesh.renderOrder = -2;
  return mesh;
}

/*
  The way in, in metres: forty metres of raw concrete backstage. A lamp comes on
  ahead of you, stutters, and dies once you are past it. The last part is wide and
  high, and there hangs the curtain. Once the show runs, the same way is a party.
*/
const [W, H, LW, LH] = [1.3, 2.7, 4.55, 9.45];
const LAMPS = [3, 8, 13, 18, 23, 28, 33];
const CONCRETE = /* glsl */ `
  uniform float uDeep; uniform float uDark; uniform float uSpot; uniform float uLeak;
  float grain(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + 1.0), f.x), f.y); }
  float cloud(vec2 p) { return grain(p) * 0.55 + grain(p * 2.7) * 0.3 + grain(p * 7.1) * 0.15; }
  // How bright the lamp this deep in the passage is.
  float lampAt(float deep) {
    float ahead = smoothstep(uDeep + 11.0, uDeep + 8.0, deep);
    float gone = smoothstep(uDeep - 1.0, uDeep - 3.0, deep);
    // It stutters as it comes on and as it goes. Slowly for people who want calm.
    float shake = step(0.45, hash(floor(uTime * 11.0) + deep * 3.7));
    float edge = max(ahead * (1.0 - ahead) * 4.0, gone * (1.0 - gone) * 4.0);
    float bad = step(0.66, hash(deep * 1.3)) * step(0.8, hash(floor(uTime * 5.0) + deep));
    float on = ahead * (1.0 - gone) * mix(1.0, shake, min(1.0, edge) * (1.0 - uStill)) * (1.0 - 0.7 * bad * (1.0 - uStill));
    float wave = 0.5 + 0.5 * cos((deep * 0.2 - uBeat * 0.5 * (1.0 - 0.7 * uStill)) * 3.1416);
    return mix(on * uDark, 0.35 + 0.9 * wave, uParty);
  }
  vec3 lampColor(float deep) { return mix(vec3(0.92, 0.8, 0.52), paletteOf(deep * 0.2) * 1.5, uParty); }
  // Everything that shines in here.
  vec3 backstage(vec3 at, vec3 n) {
    vec3 light = vec3(0.004, 0.005, 0.008) + 0.03 * uParty * uColors[1];
    float cell = clamp(floor((-at.z - 0.5) / 5.0), 0.0, 6.0);
    for (int i = -1; i <= 1; i++) {
      float deep = clamp(cell + float(i), 0.0, 6.0) * 5.0 + 3.0;
      if (i != 0 && deep == cell * 5.0 + 3.0) continue;
      vec3 to = vec3(0.0, 2.5, -deep) - at; float far = dot(to, to);
      light += lampColor(deep) * lampAt(deep) * (0.05 + max(dot(n, to * inversesqrt(far)), 0.0)) * mix(0.72, 1.4, uParty) / (0.45 + far);
    }
    // A red light over the curtain, breathing.
    vec3 red = vec3(0.0, 8.7, -${(PASSAGE - 5).toFixed(1)}) - at; float off = dot(red, red);
    light += vec3(1.0, 0.03, 0.015) * uDark * (1.0 - uParty) * (0.8 + 0.2 * sin(uTime * 1.6)) * (0.15 + max(dot(n, red * inversesqrt(off)), 0.0)) * 5.5 / (4.0 + off);
    // The light on the curtain comes back into the room, and what leaks out under it.
    float near = max(0.0, 1.0 - (at.z + ${CURTAIN.toFixed(1)}) / 16.0);
    light += vec3(0.75, 0.16, 0.12) * uSpot * near * near * 0.35;
    light += mix(vec3(0.5, 0.6, 1.0) * uLeak * 0.35, uScreenGlow * 1.2, uParty) * exp(-(at.z + ${CURTAIN.toFixed(1)}) * 0.55) * mix(exp(-at.y * 1.6), 1.0, uParty);
    return light;
  }
`;
function passage(glow, own) {
  const group = new Group();
  group.scale.setScalar(1 / GRAND);
  const [turn, end] = [-(PASSAGE - LOBBY), -PASSAGE];
  // Kinds: 0 floor, 1 wall, 2 ceiling, 3 pipes and boxes, 5 the lamps themselves.
  const shell = new Quads()
    .add([-W, 0, 0.4], [W, 0, 0.4], [W, 0, turn], [-W, 0, turn], [0, 0, 0])
    .add([-W, 0, 0.4], [-W, 0, turn], [-W, H, turn], [-W, H, 0.4], [1, 0, 0])
    .add([W, 0, turn], [W, 0, 0.4], [W, H, 0.4], [W, H, turn], [1, 0, 0])
    .add([-W, H, turn], [W, H, turn], [W, H, 0.4], [-W, H, 0.4], [2, 0, 0])
    .add([-LW, 0, turn], [LW, 0, turn], [LW, 0, end], [-LW, 0, end], [0, 0, 0])
    .add([-LW, 0, turn], [-LW, 0, end], [-LW, LH, end], [-LW, LH, turn], [1, 0, 0])
    .add([LW, 0, end], [LW, 0, turn], [LW, LH, turn], [LW, LH, end], [1, 0, 0])
    .add([-LW, LH, end], [LW, LH, end], [LW, LH, turn], [-LW, LH, turn], [2, 0, 0])
    // The wall the narrow part comes out of, seen on the way home.
    .add([LW, 0, turn], [W, 0, turn], [W, LH, turn], [LW, LH, turn], [1, 0, 0])
    .add([-W, 0, turn], [-LW, 0, turn], [-LW, LH, turn], [-W, LH, turn], [1, 0, 0])
    .add([W, H, turn], [-W, H, turn], [-W, LH, turn], [W, LH, turn], [1, 0, 0]);
  const long = PASSAGE - LOBBY;
  const pipe = (r, x, y) => paint(new CylinderGeometry(r, r, long, 10, 1, true).rotateX(Math.PI / 2).translate(x, y, -long / 2), [3, 0.32, 0]);
  const parts = [pipe(0.07, -W + 0.12, H - 0.13), pipe(0.045, -W + 0.27, H - 0.09), pipe(0.03, W - 0.07, H - 0.35), pipe(0.03, W - 0.07, H - 0.44), pipe(0.09, W - 0.16, H - 0.12)];
  for (let deep = 1.8; deep < long; deep += 3.6) parts.push(paint(new BoxGeometry(0.4, 0.05, 0.07).translate(-W + 0.2, H - 0.2, -deep), [3, 0.2, 0]), paint(new BoxGeometry(0.05, 0.22, 0.07).translate(W - 0.05, H - 0.4, -deep), [3, 0.2, 0]));
  // Flight cases against the wall, for a band that is about to play.
  for (const [x, y, z, w, h, d] of [[-3.7, 0.55, -39.2, 1.3, 1.1, 2], [-3.75, 1.45, -39.4, 1.1, 0.7, 1.5], [-3.8, 0.45, -41.7, 1.1, 0.9, 1.6], [3.75, 0.65, -40.4, 1.2, 1.3, 2.4], [3.8, 0.4, -43, 1.1, 0.8, 1.4]]) {
    parts.push(paint(new BoxGeometry(w, h, d).translate(x, y, z), [3, 0.09, 0]));
    for (const side of [-1, 1]) for (const up of [-1, 1]) parts.push(paint(new BoxGeometry(w + 0.03, 0.04, 0.04).translate(x, y + (up * h) / 2, z + (side * d) / 2), [3, 0.75, 0]), paint(new BoxGeometry(0.04, 0.04, d + 0.03).translate(x + (side * w) / 2, y + (up * h) / 2, z), [3, 0.75, 0]));
  }
  for (const deep of LAMPS) {
    parts.push(paint(new CylinderGeometry(0.1, 0.12, 0.09, 16).translate(0, H - 0.045, -deep), [3, 0.25, 0]), paint(new SphereGeometry(0.062, 14, 10).scale(1, 1.3, 1).translate(0, H - 0.15, -deep), [5, deep, 0]));
    for (let i = 0; i < 6; i += 1) parts.push(paint(new CylinderGeometry(0.006, 0.006, 0.2, 5).translate(Math.cos(i * 1.047) * 0.095, H - 0.18, -deep + Math.sin(i * 1.047) * 0.095), [3, 0.15, 0]));
  }
  const material = shade(glow, {
    uniforms: own,
    vertex: "attribute vec4 tint; varying vec3 vAt; varying vec3 vFace; varying vec4 vKind; void main() { vAt = position; vFace = normal; vKind = tint; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragment: `${CONCRETE} varying vec3 vAt; varying vec3 vFace; varying vec4 vKind;
      void main() {
        vec3 n = normalize(vFace); vec3 eye = normalize(cameraPosition * ${GRAND.toFixed(1)} - vAt);
        if (vKind.x > 4.5) { gl_FragColor = vec4(finish(lampColor(vKind.y) * (0.04 + 3.2 * lampAt(vKind.y))), 1.0); return; }
        if (vKind.x > 2.5) {
          vec3 light = backstage(vAt, n);
          gl_FragColor = vec4(finish(light * vKind.y * (0.8 + 0.4 * cloud(vAt.zy * 3.0))), 1.0); return;
        }
        // Along the wall, and up it or across.
        vec2 at = abs(n.x) > 0.5 ? vAt.zy : abs(n.y) > 0.5 ? vAt.zx : vAt.xy;
        float stain = cloud(at * vec2(0.7, 0.5) + n.xy * 9.0); float fine = cloud(at * 6.0);
        vec3 stone = vec3(0.34, 0.33, 0.32) * (0.45 + 0.75 * stain) * (0.8 + 0.35 * fine);
        float dent = 0.0;
        if (vKind.x > 0.5) {
          // Poured in panels, with the holes of the ties that held them.
          vec2 panel = vec2(2.4, 1.35); vec2 in_ = abs(fract(at / panel) - 0.5) * panel;
          float joint = smoothstep(0.012, 0.03, min(panel.x * 0.5 - in_.x, panel.y * 0.5 - in_.y));
          vec2 tie = abs(in_ - vec2(0.75, 0.38));
          float hole = smoothstep(0.03, 0.045, length(tie));
          stone *= (0.35 + 0.65 * joint) * (0.25 + 0.75 * hole);
          // Water has run down here for years.
          if (vKind.x < 1.5) stone *= 1.0 - 0.45 * smoothstep(0.45, 0.75, grain(vec2(at.x * 3.1, at.y * 0.25))) * smoothstep(0.2, 2.4, at.y);
          dent = fine - 0.5;
        }
        vec3 light = backstage(vAt, normalize(n + vec3(dent * 0.25, dent * 0.2, dent * 0.25)));
        vec3 color = stone * light;
        if (vKind.x < 0.5) {
          // Puddles: the lamps stand on their heads in them.
          float wet = smoothstep(0.42, 0.6, cloud(vAt.xz * vec2(0.8, 0.45)));
          color *= 1.0 - 0.55 * wet;
          vec3 back = reflect(-eye, normalize(vec3((grain(vAt.xz * 9.0 + uTime * 0.3) - 0.5) * 0.05, 1.0, (grain(vAt.zx * 9.0 - uTime * 0.3) - 0.5) * 0.05)));
          float cell = clamp(floor((-vAt.z - 0.5) / 5.0), 0.0, 6.0);
          for (int i = 0; i <= 2; i++) {
            float deep = clamp(cell + float(i), 0.0, 6.0) * 5.0 + 3.0;
            vec3 way = normalize(vec3(0.0, 2.55, -deep) - vAt);
            color += lampColor(deep) * lampAt(deep) * wet * pow(max(dot(way, back), 0.0), 260.0) * 2.2;
          }
          vec3 up = normalize(vec3(0.0, 3.2, -${CURTAIN.toFixed(1)}) - vAt);
          color += vec3(0.8, 0.1, 0.08) * uSpot * wet * pow(max(dot(up, back), 0.0), 14.0) * 0.5;
        }
        // Lines of light along the edges, only once there is something to celebrate.
        float rim = abs(n.x) > 0.5 ? min(vAt.y, 9.0) : 9.0;
        float run = 0.5 + 0.5 * sin(vAt.z * 0.9 + uBeat * 3.1416 * (1.0 - 0.7 * uStill));
        color += uParty * mix(uColors[0], uColors[1], run) * (smoothstep(0.05, 0.02, abs(rim - 0.12)) * 1.6 + 0.12 * exp(-rim * 2.5)) * (0.4 + run);
        gl_FragColor = vec4(finish(color * 2.1), 1.0);
      }`,
  });
  group.add(shell.mesh(material), new Mesh(join(parts), material));

  // Painted on the concrete long ago.
  const words = stencils();
  const paintOn = new Quads();
  const put = (side, from, wide, y, tall, row) => {
    const [x, uv] = [side * (W - 0.004), [0, 1 - (row + 1) / 4, 1, 1 - row / 4]];
    if (side < 0) paintOn.add([x, y, -from], [x, y, -from - wide], [x, y + tall, -from - wide], [x, y + tall, -from], [1, 0, 0], 0, uv);
    else paintOn.add([x, y, -from - wide], [x, y, -from], [x, y + tall, -from], [x, y + tall, -from - wide], [1, 0, 0], 0, uv);
  };
  put(-1, 6, 2.4, 1.25, 0.6, 0); put(1, 15.5, 2.4, 1.2, 0.6, 2); put(-1, 25.5, 2.4, 1.25, 0.6, 3); put(1, 29.5, 2.4, 1.25, 0.6, 1);
  const letters = paintOn.mesh(shade(glow, {
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    uniforms: { ...own, uWords: { value: words } },
    vertex: "varying vec2 vUv; varying vec3 vAt; varying vec3 vFace; void main() { vUv = uv; vAt = position; vFace = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragment: `${CONCRETE} uniform sampler2D uWords; varying vec2 vUv; varying vec3 vAt; varying vec3 vFace;
      void main() { float ink = texture2D(uWords, vUv).r * smoothstep(0.25, 0.5, cloud(vAt.zy * 5.0)); gl_FragColor = vec4(finish(vec3(0.75, 0.72, 0.66) * backstage(vAt, vFace) * 2.1), ink * 0.85); }`,
  }));
  letters.renderOrder = 1;
  group.add(letters, curtain(glow, own));

  const texture = exitSign();
  const signs = shade(glow, {
    uniforms: { uSign: { value: texture } },
    vertex: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragment: "varying vec2 vUv; uniform sampler2D uSign; void main() { vec3 ink = texture2D(uSign, vUv).rgb; gl_FragColor = vec4(finish(ink * ink * 1.8), 1.0); }",
  });
  const sign = (width, height, x, y, z) => new PlaneGeometry(width, height).rotateY(Math.PI).translate(x, y, z);
  group.add(new Mesh(sign(0.58, 0.22, 0, 2.56, -0.03), signs));

  // The mouth of it in the stand, in the stadium's own steps, with a sign to find it again.
  const mouth = new Group();
  const [z, wall] = [-PASSAGE / GRAND, [0.13, 0.12, 0.16]];
  const [o, top, i, roof] = [1.98, 3.26, LW / GRAND + 0.03, LH / GRAND + 0.03];
  mouth.add(new Mesh(join([
    box(o - i, top + 3, 7, -(o + i) / 2, (top - 3) / 2, z + 3.5, wall), box(o - i, top + 3, 7, (o + i) / 2, (top - 3) / 2, z + 3.5, wall),
    box(o * 2, top - roof, 7, 0, (top + roof) / 2, z + 3.5, wall), box(o * 2, 3, 7, 0, -1.56, z + 3.5, wall),
    box(3.1, 1.24, 0.2, 0, top + 0.66, z + 0.24, [0.02, 0.02, 0.02]),
  ]), solid(glow)), new Mesh(sign(2.9, 1.08, 0, top + 0.66, z + 0.12), signs));
  return { way: group, mouth };
}

function stencils() {
  const canvas = document.createElement("canvas");
  canvas.width = 512; canvas.height = 512;
  const pen = canvas.getContext("2d");
  pen.fillStyle = "#000"; pen.fillRect(0, 0, 512, 512);
  pen.fillStyle = "#fff"; pen.textAlign = "center"; pen.textBaseline = "middle";
  pen.font = "900 84px Impact, 'Arial Narrow', Inter, sans-serif";
  ["STAGE \u2192", "\u2190 STAGE", "QUIET PLEASE", "NO WAY BACK"].forEach((text, row) => pen.fillText(text, 256, row * 128 + 66, 490));
  // The bridges of a stencil.
  pen.fillStyle = "#000";
  for (let row = 0; row < 4; row += 1) pen.fillRect(0, row * 128 + 62, 512, 5);
  return new CanvasTexture(canvas);
}

/*
  Two sheets of velvet and a swag above them. Each sheet is gathered towards its
  own side, the top first and the heavy hem after it.
*/
function curtain(glow, own) {
  const group = new Group();
  const cloth = new PlaneGeometry(1, 1, 150, 14).translate(0.5, 0.5, 0);
  const swag = new PlaneGeometry(1, 1, 90, 6).translate(0.5, 0.5, 0);
  const velvet = (side, top) => {
    const mesh = new Mesh(top ? swag : cloth, shade(glow, {
      bothSides: true,
      uniforms: { ...own, uSide: { value: side } },
      vertex: `uniform float uOpen; uniform float uSide; varying vec3 vAt; varying vec3 vFace; varying vec2 vPart;
        void main() {
          vPart = position.xy;
          float u = position.x; float y = position.y; vec3 at; float slope;
          ${top ? `
          float x = (u - 0.5) * 2.0; float loop_ = abs(sin(u * 3.1416 * 4.0));
          at = vec3(x * ${LW.toFixed(2)}, ${LH.toFixed(2)} - (1.0 - y) * (0.75 + 0.55 * loop_), 0.42 + 0.07 * sin(u * 150.0) + 0.1 * loop_ * (1.0 - y));
          slope = cos(u * 150.0) * 1.1;` : `
          float lag = smoothstep(0.0, 1.0, clamp(uOpen * 1.35 - (1.0 - y) * 0.35 * (1.0 - 0.4 * u), 0.0, 1.0));
          float room = mix(1.0, 0.15, lag);
          // A little too wide, so they overlap in the middle while they are shut.
          float reach = u * 1.03 * room;
          float folds = 15.0; float wave = u * folds * 6.2832;
          float deep = mix(0.085, 0.26, lag);
          float swing = 0.12 * sin(uTime * 1.1 + u * 5.0) * (1.0 - y) * (0.15 + 3.0 * lag * (1.0 - lag));
          at = vec3(uSide * (${LW.toFixed(2)} * (1.0 - reach)) , y * ${(LH - 0.15).toFixed(2)} + 0.06, uSide * 0.05 + deep * sin(wave) + 0.4 * deep * sin(wave * 0.37 + 1.7) + swing);
          slope = -uSide * cos(wave) * mix(1.3, 2.4, lag);`}
          at.z -= ${CURTAIN.toFixed(1)};
          vAt = at; vFace = normalize(vec3(-slope, 0.12, 1.0));
          gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 1.0);
        }`,
      fragment: `${CONCRETE} uniform float uOpen; varying vec3 vAt; varying vec3 vFace; varying vec2 vPart;
        void main() {
          vec3 n = normalize(gl_FrontFacing ? vFace : -vFace); if (cameraPosition.z * ${GRAND.toFixed(1)} < vAt.z) n = -abs(n) * vec3(1.0, -1.0, 1.0); else n.z = abs(n.z);
          vec3 eye = normalize(cameraPosition * ${GRAND.toFixed(1)} - vAt);
          // Velvet is dark where you look straight at it and bright at its edges.
          float sheen = pow(1.0 - abs(dot(n, eye)), 2.0);
          float nap = 0.85 + 0.3 * grain(vAt.xy * vec2(60.0, 9.0));
          vec3 red = ${top ? "vec3(0.34, 0.012, 0.02)" : "vec3(0.42, 0.012, 0.022)"} * nap;
          vec3 light = backstage(vAt, n) * 2.0;
          // One round lamp from behind you, not quite steady.
          vec2 aim = vec2(0.10 * sin(uTime * 0.9), 3.5 + 0.07 * sin(uTime * 1.3));
          // Round for whoever stands near the lamp, whatever the folds do.
          vec2 lamp = vec2(0.0, 2.6); vec2 onIt = lamp + (vAt.xy - lamp) * 9.0 / (${(CURTAIN - 9).toFixed(1)} * -1.0 - vAt.z);
          float off = length(onIt - aim);
          float disc = smoothstep(2.95, 2.7, off) * (1.0 - 0.45 * smoothstep(0.6, 2.8, off)) + 0.05 * exp(-max(off - 2.8, 0.0) * 0.8);
          float fold = max(dot(n, normalize(vec3(0.55, 0.3, 0.8))), 0.0);
          light += vec3(1.0, 0.93, 0.8) * uSpot * (disc * (0.08 + 1.5 * fold * fold) * 1.5 + 0.02);
          vec3 color = red * light * (0.4 + 1.1 * sheen) + vec3(1.0, 0.5, 0.42) * sheen * light * 0.02;
          ${top ? "color = mix(color, vec3(0.75, 0.42, 0.08) * light * 0.8, smoothstep(0.16, 0.1, vPart.y));" : `
          // Gold at the hem, and what is behind it shines out below and in the gap.
          color = mix(color, vec3(0.75, 0.42, 0.08) * light * (0.6 + 0.8 * step(0.5, fract(vPart.x * 240.0))), smoothstep(0.035, 0.03, vPart.y));
          float gap = exp(-abs(vAt.x + 0.03 * sin(vAt.y * 1.7 + uTime * 0.5)) * 34.0) * step(uOpen, 0.02) * (0.35 + 0.65 * grain(vec2(vAt.y * 1.3, uTime * 0.4))) + exp(-max(vAt.y - 0.05, 0.0) * 11.0) * 0.5;
          color += vec3(0.55, 0.65, 1.0) * uLeak * gap * 0.4;`}
          gl_FragColor = vec4(finish(color * 1.5), 1.0);
        }`,
    }));
    mesh.frustumCulled = false;
    return mesh;
  };
  group.add(velvet(-1, false), velvet(1, false), velvet(1, true));
  return group;
}

// The wall round the door and the back of the door itself, for the size of this door.
export function threshold(glow, { width, height }) {
  const [w, h, s, dark] = [1.3, 2.7, width / 2, [0.12, 0.11, 0.15]];
  const wall = new Quads()
    .add([w, 0, -0.02], [s, 0, -0.02], [s, h, -0.02], [w, h, -0.02], dark, 0.1)
    .add([-s, 0, -0.02], [-w, 0, -0.02], [-w, h, -0.02], [-s, h, -0.02], dark, 0.1)
    .add([s, height, -0.02], [-s, height, -0.02], [-s, h, -0.02], [s, h, -0.02], dark, 0.1);
  const leaf = [box(width, height, 0.06, 0, height / 2, -0.02, [0.07, 0.07, 0.08], 0.12), box(width - 0.06, 0.3, 0.012, 0, 0.18, -0.056, [0.3, 0.3, 0.33], 0.3), box(0.05, 0.62, 0.05, width / 2 - 0.16, 1.12, -0.13, [0.5, 0.5, 0.55], 0.35),
    ...[0.86, 1.38].map((y) => box(0.05, 0.05, 0.09, width / 2 - 0.16, y, -0.085, [0.4, 0.4, 0.44], 0.3)), box(width - 0.3, 0.02, 0.02, 0, height - 0.16, -0.055, [0.2, 0.2, 0.22], 0.2)];
  const material = solid(glow);
  const made = { wall: wall.mesh(material), leaf: new Mesh(join(leaf), material) };
  for (const mesh of Object.values(made)) mesh.scale.setScalar(1 / GRAND);
  return made;
}

// The way in, which is all there is while you are still in the hall.
export function tunnel(glow) {
  // Belong to the passage alone: how deep in it you are, its lamps, the light on the curtain, the curtain.
  const own = { uDeep: { value: 0 }, uDark: { value: 1 }, uSpot: { value: 0 }, uLeak: { value: 0 }, uOpen: { value: 0 } };
  return { ...passage(glow, own), own };
}
// Everything behind the curtain that stands still, one piece at a time.
export const pieces = (glow, light) => [() => roof(glow, light), () => field(glow), () => stands(glow, light), () => ribbons(glow), () => stage(glow)];
export { NARROW, ROUND, screen, spot };

import { BoxGeometry, BufferAttribute, BufferGeometry, CircleGeometry, CylinderGeometry, Group, Mesh, PlaneGeometry, Points, SphereGeometry, BackSide, NoBlending } from "three";
import { exitSign } from "@/pages/movie/theatre/textures";
import { BOWL, DANCER, FIELD, PASSAGE, SCREEN, standAt } from "@/pages/movie/theatre/stadium/doors";
import { ADD, join, paint, Quads, shade, solid } from "@/pages/movie/theatre/stadium/glow";

/* Everything that stands still: the passage, the stadium, the stage and its screen. */
export const DECK = DANCER.y;
const NARROW = 90 / (90 + BOWL.narrow);
// The stands run round to both sides of the big screen.
const ROUND = 2.42;
const GAP = 0.0264;
const spot = (out, turn, y) => [Math.sin(turn) * out * NARROW, y, BOWL.z + Math.cos(turn) * out];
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
  const step = light ? 2 : 1;
  for (let out = 58; out < 78; out += step) { const y = standAt(out); const skip = out + step > 72; ring(out, out, out === 58 ? FIELD : standAt(out - step + 0.001), y, gray.map((value) => value * 0.6), { skip }); ring(out, out + step, y, y, gray, { skip }); }
  ring(78, 82, 3.3, 3.3, gray);
  ring(82, 82, 3.3, 8, [0.1, 0.09, 0.13]);
  // The upper tier hangs over the walkway.
  ring(80, 80, 6.2, 8.9, [0.06, 0.05, 0.08]);
  ring(80, 82, 8.9, 8.9, gray);
  ring(82, 80, 6.2, 6.2, [0.1, 0.09, 0.13]);
  for (let out = 82; out < 120; out += step * 2) { const y = standAt(out + 0.001); ring(out, out, Math.max(8, standAt(out - step * 2 + 0.001)), y, gray.map((value) => value * 0.6)); ring(out, out + step * 2, y, y, gray); }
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
  const z = -117.9;
  quads.add([-38, FIELD + 0.5, z], [38, FIELD + 0.5, z], [38, DECK - 0.3, z], [-38, DECK - 0.3, z], [2, 0, 0], 0, [-19, 0, 19, 1]);
  return quads.mesh(shade(glow, {
    vertex: "attribute vec4 tint; varying vec2 vUv; varying float vRow; void main() { vUv = uv; vRow = tint.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragment: `varying vec2 vUv; varying float vRow;
      void main() {
        float go = uBeat * 0.5 * (1.0 - 0.8 * uStill);
        vec2 cell = vec2(vUv.x * 2.0, vUv.y * (vRow > 1.5 ? 6.0 : 4.0));
        vec2 dot_ = fract(cell * 2.0) - 0.5;
        float lamp = smoothstep(0.5, 0.2, length(dot_));
        float band = 0.5 + 0.5 * sin(vUv.x * 0.42 - go * 3.1416 + (vRow > 1.5 ? abs(vUv.y - 0.5) * 5.0 : vUv.y * 1.5));
        vec3 color = mix(uColors[0], uColors[1], smoothstep(0.2, 0.8, band));
        color = mix(color, uColors[2], smoothstep(0.86, 1.0, sin(vUv.x * 0.17 + go * 2.0) * 0.5 + 0.5));
        gl_FragColor = vec4(finish(color * (0.25 + 1.1 * band * band) * mix(1.0, lamp * 2.2, 0.55)), 1.0);
      }`,
  }));
}

function field(glow) {
  const ground = new Mesh(new CircleGeometry(60, 64).rotateX(-Math.PI / 2).scale(NARROW, 1, 1).translate(0, FIELD, BOWL.z), shade(glow, {
    vertex: "varying vec3 vAt; void main() { vAt = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragment: "varying vec3 vAt; void main() { float seam = smoothstep(0.02, 0.05, abs(fract(vAt.x * 0.25) - 0.5)) * smoothstep(0.02, 0.05, abs(fract(vAt.z * 0.25) - 0.5)); gl_FragColor = vec4(finish(vec3(0.13, 0.12, 0.16) * (0.6 + 0.4 * seam) * lit(vAt, vec3(0.0, 1.0, 0.0))), 1.0); }",
  }));
  return ground;
}

function sky(glow) {
  const dome = new Mesh(new SphereGeometry(232, 32, 20).translate(0, 0, BOWL.z), shade(glow, {
    side: BackSide,
    vertex: "varying vec3 vWay; void main() { vWay = position - vec3(0.0, 0.0, -86.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragment: `varying vec3 vWay;
      void main() {
        vec3 way = normalize(vWay);
        vec3 color = mix(vec3(0.05, 0.012, 0.09), vec3(0.004, 0.005, 0.022), smoothstep(-0.05, 0.75, way.y));
        color += uColors[0] * 0.05 * exp(-max(way.y, 0.0) * 5.0);
        vec2 net = vec2(atan(way.x, way.z) * 60.0, asin(way.y) * 70.0);
        vec2 id = floor(net); vec2 off = fract(net) - 0.5 - (vec2(hash2(id), hash2(id + 7.0)) - 0.5) * 0.7;
        float star = step(0.8, hash2(id + 3.0)) * smoothstep(0.09, 0.0, length(off)) * (0.6 + 0.4 * sin(uTime * 2.0 + hash2(id) * 40.0));
        color += star * smoothstep(0.1, 0.4, way.y) * 0.9;
        gl_FragColor = vec4(finish(color), 1.0);
      }`,
  }));
  dome.renderOrder = 2;
  return dome;
}

function stage(glow) {
  const group = new Group();
  const black = [0.05, 0.05, 0.06];
  const parts = [
    box(76, DECK - FIELD - 0.02, 27, 0, (DECK + FIELD) / 2 - 0.02, -131.5, black),
    paint(new CylinderGeometry(9, 9.4, DECK - FIELD - 0.02, 40).translate(0, (DECK + FIELD) / 2 - 0.02, DANCER.z), black),
    box(9, DECK - FIELD - 0.02, 8, 0, (DECK + FIELD) / 2 - 0.02, -116, black),
  ];
  // The frame of the big screen, the towers beside it and the trusses that carry the lamps.
  const [w, h, m] = [SCREEN.width / 2, SCREEN.height / 2, SCREEN.middle];
  const steel = [0.14, 0.14, 0.17];
  parts.push(box(w * 2 + 4, 2, 2, 0, m + h + 1, SCREEN.z, steel), box(w * 2 + 4, 2, 2, 0, m - h - 1, SCREEN.z, steel));
  for (const side of [-1, 1]) {
    parts.push(box(2, h * 2, 2, side * (w + 1), m, SCREEN.z, steel));
    for (const [x, z] of [[47, -136], [52, -136], [47, -141], [52, -141]]) parts.push(box(0.5, 62, 0.5, side * x, 20, z, steel));
    for (let y = -8; y < 50; y += 5) { parts.push(box(5, 0.35, 0.35, side * 49.5, y, -136, steel), paint(new BoxGeometry(0.28, 7, 0.28).rotateZ(side * 0.785).translate(side * 49.5, y + 2.5, -136), steel)); }
    // Line arrays: speakers hung in a curve.
    for (let i = 0; i < 13; i += 1) {
      const lean = i * 0.045;
      parts.push(paint(new BoxGeometry(5.4, 1.7, 3).rotateX(lean).translate(side * 49.5, 42 - i * 1.85, -132 + i * i * 0.022), [0.035, 0.035, 0.04]));
      parts.push(paint(new BoxGeometry(4.6, 1.1, 0.1).rotateX(lean).translate(side * 49.5, 42 - i * 1.85, -130.42 + i * i * 0.022), [0.1, 0.1, 0.115]));
    }
    // Bass bins on the floor.
    for (let i = 0; i < 6; i += 1) for (let j = 0; j < 2; j += 1) {
      const [x, y] = [side * (42 + (i % 3) * 4.2), FIELD + 1.9 + j * 3.8];
      if (i > 2) continue;
      parts.push(box(4, 3.6, 3, x, y, -124, [0.04, 0.04, 0.045]), paint(new CylinderGeometry(1.45, 1.1, 0.3, 24).rotateX(Math.PI / 2).translate(x, y, -122.4), [0.12, 0.12, 0.13]));
    }
  }
  for (const [y, z] of [[49, -138], [46, -120]]) {
    for (const [dy, dz] of [[0, 0], [2, 0], [1, 1.7]]) parts.push(box(108, 0.35, 0.35, 0, y + dy, z + dz, steel));
    for (let x = -52; x <= 52; x += 4) parts.push(paint(new BoxGeometry(0.22, 2.9, 0.22).rotateZ(((x / 4) % 2 ? 1 : -1) * 0.8).translate(x, y + 1, z), steel));
  }
  group.add(new Mesh(join(parts), solid(glow)));

  // A floor of light, tiles that change on the beat.
  const top = [new PlaneGeometry(76, 27).rotateX(-Math.PI / 2).translate(0, DECK, -131.5), new CircleGeometry(9, 40).rotateX(-Math.PI / 2).translate(0, DECK, DANCER.z), new PlaneGeometry(9, 4).rotateX(-Math.PI / 2).translate(0, DECK + 0.004, -118.5)];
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
        gl_FragColor = vec4(finish(color * tile * (0.35 + 0.9 * smoothstep(34.0, 6.0, far)) + vec3(0.012)), 1.0);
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
    fragment: "varying float vOn; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; float glow = smoothstep(0.32, 0.2, r) + 0.35 * pow(max(1.0 - r, 0.0), 2.5); gl_FragColor = vec4(vec3(1.0, 0.78, 0.42) * glow * vOn, 0.0); }",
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
    uniforms: { uLive: { value: 0 } },
    vertex: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragment: `varying vec2 vUv; uniform float uLive;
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
        gl_FragColor = vec4((finish(color * 0.7) * (1.0 - seam)) * (1.0 - live), 1.0 - live);
      }`,
  }));
  mesh.renderOrder = -2;
  return mesh;
}

/* The way in: dark walls, bands of light that run ahead of you. */
function passage(glow) {
  const [w, h] = [1.3, 2.7];
  const group = new Group();
  const inside = new Quads()
    .add([-w, 0, 0.4], [w, 0, 0.4], [w, 0, -PASSAGE], [-w, 0, -PASSAGE], [0, 0, 0], 0, [-1, 0, 1, 1])
    .add([-w, 0, 0.4], [-w, 0, -PASSAGE], [-w, h, -PASSAGE], [-w, h, 0.4], [1, 0, 0])
    .add([w, 0, -PASSAGE], [w, 0, 0.4], [w, h, 0.4], [w, h, -PASSAGE], [1, 0, 0])
    .add([-w, h, -PASSAGE], [w, h, -PASSAGE], [w, h, 0.4], [-w, h, 0.4], [2, 0, 0], 0, [-1, 0, 1, 1]);
  group.add(inside.mesh(shade(glow, {
    vertex: "attribute vec4 tint; varying vec3 vAt; varying float vKind; void main() { vAt = position; vKind = tint.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragment: `varying vec3 vAt; varying float vKind;
      void main() {
        float deep = -vAt.z;
        float go = uBeat * 0.5 * (1.0 - 0.7 * uStill);
        // Hoops of light every two metres.
        float near = (fract(deep / 2.0) - 0.5) * 2.0;
        float hoop = floor(deep / 2.0);
        float wave = 0.5 + 0.5 * cos((hoop - go * 2.0) * 1.5708);
        vec3 color = mix(uColors[0], uColors[1], fract(hoop * 0.5) * 2.0);
        float line = smoothstep(0.075, 0.045, abs(near));
        vec3 light = color * (line * (0.5 + 1.6 * wave) + (0.03 + 0.2 * wave) * exp(-abs(near) * 2.6));
        if (vKind < 0.5) {
          // Arrows on the floor, towards the noise.
          float along = fract((deep - abs(vAt.x) * 0.9) * 0.5 - go * 2.0);
          light = light * 0.35 + uColors[2] * smoothstep(0.3, 0.26, abs(along - 0.5) * 1.2) * smoothstep(0.62, 0.56, abs(vAt.x)) * 0.32;
        }
        // The show at the end of it shines in.
        light += uScreenGlow * 0.32 * exp((deep - ${PASSAGE.toFixed(1)}) * 0.42);
        light += vec3(0.02, 0.012, 0.03);
        gl_FragColor = vec4(finish(light), 1.0);
      }`,
  })));
  // The mouth of it in the stand, with a sign to find it again.
  const wall = [0.13, 0.12, 0.16];
  const [o, top, i, roof] = [1.98, 3.26, w + 0.06, h + 0.06];
  group.add(new Mesh(join([
    box(o - i, top + 3, 7, -(o + i) / 2, (top - 3) / 2, -PASSAGE + 3.5, wall), box(o - i, top + 3, 7, (o + i) / 2, (top - 3) / 2, -PASSAGE + 3.5, wall),
    box(o * 2, top - roof, 7, 0, (top + roof) / 2, -PASSAGE + 3.5, wall), box(o * 2, 3, 7, 0, -1.56, -PASSAGE + 3.5, wall),
    box(3.1, 1.24, 0.2, 0, top + 0.66, -PASSAGE + 0.24, [0.02, 0.02, 0.02]),
  ]), solid(glow)));
  const texture = exitSign();
  const sign = (width, height, x, y, z) => new PlaneGeometry(width, height).rotateY(Math.PI).translate(x, y, z);
  group.add(new Mesh(join([sign(2.9, 1.08, 0, top + 0.66, -PASSAGE + 0.12), sign(0.58, 0.22, 0, 2.56, -0.03)]), shade(glow, {
    uniforms: { uSign: { value: texture } },
    vertex: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragment: "varying vec2 vUv; uniform sampler2D uSign; void main() { vec3 ink = texture2D(uSign, vUv).rgb; gl_FragColor = vec4(finish(ink * ink * 1.8), 1.0); }",
  })));
  return group;
}

// The wall round the door and the back of the door itself, for the size of this door.
export function threshold(glow, { width, height }) {
  const [w, h, s, dark] = [1.3, 2.7, width / 2, [0.12, 0.11, 0.15]];
  const wall = new Quads()
    .add([w, 0, -0.02], [s, 0, -0.02], [s, h, -0.02], [w, h, -0.02], dark, 0.1)
    .add([-s, 0, -0.02], [-w, 0, -0.02], [-w, h, -0.02], [-s, h, -0.02], dark, 0.1)
    .add([s, height, -0.02], [-s, height, -0.02], [-s, h, -0.02], [s, h, -0.02], dark, 0.1);
  const leaf = [box(width, height, 0.06, 0, height / 2, -0.02, [0.07, 0.07, 0.08], 0.12), box(width * 0.7, 0.06, 0.06, 0, 1.02, -0.1, [0.5, 0.5, 0.55], 0.2)];
  const material = solid(glow);
  return { wall: wall.mesh(material), leaf: new Mesh(join(leaf), material) };
}

export function arena(glow, { light }) {
  const group = new Group();
  const big = screen(glow);
  group.add(sky(glow), field(glow), stands(glow, light), ribbons(glow), stage(glow), big, passage(glow));
  return { group, screen: big };
}
export { NARROW, ROUND, spot };

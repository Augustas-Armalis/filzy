import { BufferAttribute, BufferGeometry, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, Points } from "three";
import { seeded } from "@/pages/movie/theatre/parts";
import { DANCER, EDGE, SCREEN } from "@/pages/movie/theatre/stadium/doors";
import { DECK, spot } from "@/pages/movie/theatre/stadium/arena";
import { ADD, shade } from "@/pages/movie/theatre/stadium/glow";

/*
  Beams, lasers, fire and confetti. They sweep and swell, they never go on and off
  all at once: no more than a small part of the picture changes on a beat.
*/
const copies = (geometry, list, size, name) => {
  const many = new InstancedBufferGeometry();
  many.index = geometry.index;
  for (const key of Object.keys(geometry.attributes)) many.setAttribute(key, geometry.attributes[key]);
  many.setAttribute(name, new InstancedBufferAttribute(new Float32Array(list.flatMap((item) => item[name])), size));
  many.instanceCount = list.length;
  return many;
};

function beams(glow, light) {
  const list = [];
  const add = (from, aim, kind) => list.push({ from, aim, kind });
  const skip = light ? 2 : 1;
  // kind: whose turn, how far it swings, how wide, 1 for a laser.
  for (let i = 0; i < 14; i += skip) add([-49 + i * 7.54, 46, EDGE - 1], [(i - 6.5) * 0.045, -1, 0.75], [i, 0.34, 2.6, 0]);
  for (let i = 0; i < 10; i += skip) add([-36 + i * 8, DECK + 0.3, EDGE - 24], [(i - 4.5) * 0.09, 1, 0.32], [i + 20, 0.3, 2.2, 0]);
  for (let i = 0; i < 16; i += skip) { const turn = -2.1 + (i * 4.2) / 15; const at = spot(100, turn, 48); add(at, [-at[0] * 0.012, -0.62, (-92 - at[2]) * 0.012], [i + 40, 0.26, 3.4, 0]); }
  const fan = light ? 7 : 15;
  for (const side of [-1, 1]) for (let i = 0; i < fan; i += 1) add([side * 38, DECK + 1.5, EDGE - 2], [-side * 0.25, 0.16, 1], [i - (fan - 1) / 2, side, 0.11, 1]);
  const quad = new PlaneGeometry(2, 1, 1, 1).translate(0, 0.5, 0);
  const geometry = copies(quad, list, 3, "from");
  geometry.setAttribute("aim", new InstancedBufferAttribute(new Float32Array(list.flatMap((item) => item.aim)), 3));
  geometry.setAttribute("kind", new InstancedBufferAttribute(new Float32Array(list.flatMap((item) => item.kind)), 4));
  const mesh = new Mesh(geometry, shade(glow, {
    ...ADD, bothSides: true,
    uniforms: { uLaser: glow.uLaser },
    vertex: `attribute vec3 from; attribute vec3 aim; attribute vec4 kind; uniform float uLaser; varying vec3 vColor; varying vec2 vAt; varying float vThin;
      void main() {
        float go = uBeat * mix(1.0, 0.25, uStill);
        vec3 way = aim; float strong; vThin = kind.w;
        if (kind.w > 0.5) {
          // A fan that opens, closes and nods over the crowd.
          float open = 0.035 + 0.05 * (0.5 + 0.5 * sin(go * 0.3927));
          way = normalize(vec3(aim.x + kind.x * open, aim.y + 0.1 * sin(go * 0.7854 + kind.y), aim.z));
          strong = 0.85 * uLaser * uParty; vColor = mix(vec3(0.1, 1.0, 0.35), vec3(1.0, 0.1, 0.7), step(0.0, kind.y));
        } else {
          float turn = kind.x * 0.7;
          way = normalize(aim + vec3(sin(go * 0.7854 + turn) * kind.y, 0.0, cos(go * 0.3927 + turn * 1.3) * kind.y * 0.8));
          // Neighbours take turns, softly.
          strong = (0.42 + 0.58 * smoothstep(-0.3, 0.9, sin(go * 0.7854 + kind.x * 2.1))) * (0.9 + 0.25 * uPulse + uFlash) * 0.33 * uParty;
          vColor = paletteOf(kind.x + floor(uBeat / 16.0));
        }
        float long_ = kind.w > 0.5 ? 150.0 : 78.0;
        vec3 a = (viewMatrix * vec4(from, 1.0)).xyz; vec3 b = (viewMatrix * vec4(from + way * long_, 1.0)).xyz;
        vec3 at = mix(a, b, position.y);
        vec3 across = normalize(cross(b - a, at) + vec3(0.0001));
        float wide = kind.w > 0.5 ? kind.z : mix(0.35, kind.z * 1.9, position.y);
        at += across * position.x * wide;
        // Not right in your face.
        strong *= smoothstep(4.0, 34.0, length(at));
        vAt = vec2(position.x, position.y); vColor *= strong;
        gl_Position = projectionMatrix * vec4(at, 1.0);
      }`,
    fragment: `varying vec3 vColor; varying vec2 vAt; varying float vThin;
      void main() {
        float side = 1.0 - abs(vAt.x);
        float fall = vThin > 0.5 ? smoothstep(0.0, 0.5, side) * (1.0 - vAt.y * 0.75) : pow(side, 2.2) * pow(1.0 - vAt.y, 1.35) * (0.85 + 0.15 * sin(vAt.y * 30.0 - uTime * 0.8));
        gl_FragColor = vec4(vColor * fall, 0.0);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;

  // The lamps they come from.
  const lamps = list.filter(({ kind }) => !kind[3]);
  const flares = new BufferGeometry();
  flares.setAttribute("position", new BufferAttribute(new Float32Array(lamps.flatMap(({ from }) => from)), 3));
  flares.setAttribute("turn", new BufferAttribute(new Float32Array(lamps.map(({ kind }) => kind[0])), 1));
  const points = new Points(flares, shade(glow, {
    ...ADD,
    vertex: "attribute float turn; uniform float uPixels; varying vec3 vColor; void main() { vec4 at = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * at; vColor = paletteOf(turn + floor(uBeat / 16.0)) * (0.5 + 0.5 * smoothstep(-0.3, 0.9, sin(uBeat * 0.7854 * mix(1.0, 0.25, uStill) + turn * 2.1))) * uParty; gl_PointSize = min(7.0 * uPixels * projectionMatrix[1][1] / -at.z, 300.0); }",
    fragment: "varying vec3 vColor; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; float soft = pow(max(1.0 - r, 0.0), 3.0); gl_FragColor = vec4(vColor * soft * 0.9 + vec3(smoothstep(0.16, 0.06, r)) * uParty, 0.0); }",
  }));
  points.frustumCulled = false;
  points.renderOrder = 8;
  return [mesh, points];
}

function fire(glow, light) {
  const list = (light ? [-30, -18, 18, 30] : [-34, -26, -18, -10.5, 10.5, 18, 26, 34]).map((x, index) => ({ place: [x, DECK, EDGE - 0.6, index * 1.7] }));
  const mesh = new Mesh(copies(new PlaneGeometry(5, 11).translate(0, 5.5, 0), list, 4, "place"), shade(glow, {
    ...ADD, bothSides: true,
    uniforms: { uFire: glow.uFire },
    vertex: "attribute vec4 place; varying vec2 vUv; varying float vSeed; void main() { vUv = uv; vSeed = place.w; vec3 way = normalize(vec3(cameraPosition.x - place.x, 0.0, cameraPosition.z - place.z)); vec3 at = place.xyz + vec3(way.z, 0.0, -way.x) * position.x + vec3(0.0, position.y, 0.0); gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0); }",
    fragment: `varying vec2 vUv; varying float vSeed; uniform float uFire;
      float noise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + 1.0), f.x), f.y); }
      void main() {
        if (uFire < 0.01) discard;
        float x = (vUv.x - 0.5) * 2.0; float y = vUv.y / max(uFire, 0.02);
        float lick = noise(vec2(x * 2.5 + vSeed * 9.0, y * 3.0 - uTime * 5.0)) + 0.5 * noise(vec2(x * 6.0, y * 7.0 - uTime * 8.0 + vSeed));
        float body = smoothstep(0.75, 0.0, abs(x) * (1.3 + y * 1.2) + y * 0.95 - lick * 0.55) * smoothstep(1.2, 0.5, y);
        gl_FragColor = vec4(mix(vec3(1.0, 0.2, 0.02), vec3(1.0, 0.8, 0.35), body) * body * 1.1, 0.0);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 7;
  return mesh;
}

// Paper in the air round you. It is always the same few, sent round in circles.
function confetti(glow, light) {
  const random = seeded(77);
  const list = Array.from({ length: light ? 420 : 2200 }, () => ({ seed: [random(), random(), random(), random()] }));
  const mesh = new Mesh(copies(new PlaneGeometry(0.15, 0.085), list, 4, "seed"), shade(glow, {
    bothSides: true,
    uniforms: { uConfetti: glow.uConfetti },
    vertex: `attribute vec4 seed; uniform float uConfetti; varying vec3 vColor;
      const vec3 ROOM = vec3(44.0, 30.0, 44.0);
      void main() {
        float own = 0.6 + 0.8 * seed.w;
        vec3 at = seed.xyz * ROOM + vec3(sin(uTime * (0.8 + seed.z) + seed.w * 40.0) * 0.5, -uTime * 1.5 * own * mix(1.0, 0.4, uStill), cos(uTime * 0.9 + seed.x * 30.0) * 0.5);
        vec3 ahead = -vec3(viewMatrix[0][2], 0.0, viewMatrix[2][2]) * 16.0;
        vec3 middle = cameraPosition + ahead;
        at = middle + mod(at - middle + ROOM * 0.5, ROOM) - ROOM * 0.5;
        float a = uTime * (2.0 + 5.0 * seed.w) + seed.x * 60.0; float b = uTime * (1.5 + 3.0 * seed.z);
        vec3 p = position; p.yz = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.yz; p.xy = mat2(cos(b), -sin(b), sin(b), cos(b)) * p.xy;
        // More of it comes with a bang now and then. None of it in the way in.
        p *= step(seed.w, (0.12 + uConfetti) * uParty) * step(at.z, -14.6);
        float k = seed.z * 37.0; vColor = mix(paletteOf(k), vec3(1.0, 0.9, 0.5), step(0.6, fract(k))) * (0.5 + 0.7 * abs(sin(a)));
        p *= smoothstep(0.7, 3.0, distance(cameraPosition, at));
        gl_Position = projectionMatrix * viewMatrix * vec4(at + p, 1.0);
      }`,
    fragment: "varying vec3 vColor; void main() { gl_FragColor = vec4(finish(vColor), 1.0); }",
  }));
  mesh.frustumCulled = false;
  return mesh;
}

// The one light on the star, from the roof down to the stage.
function follow(glow) {
  const mesh = new Mesh(new PlaneGeometry(2, 1).translate(0, 0.5, 0), shade(glow, {
    ...ADD, bothSides: true,
    vertex: `varying vec2 vAt;
      void main() {
        vec3 a = (viewMatrix * vec4(-6.0, 48.0, ${(DANCER.z + 52).toFixed(1)}, 1.0)).xyz; vec3 b = (viewMatrix * vec4(STAR.x, ${DANCER.y.toFixed(1)}, STAR.y, 1.0)).xyz;
        vec3 at = mix(a, b, position.y); vec3 across = normalize(cross(b - a, at) + vec3(0.0001));
        vAt = position.xy; gl_Position = projectionMatrix * vec4(at + across * position.x * mix(0.25, 6.0, position.y), 1.0);
      }`,
    fragment: `varying vec2 vAt; void main() { float side = 1.0 - abs(vAt.x); float haze = 0.85 + 0.15 * sin(vAt.y * 22.0 - uTime * 0.7 + vAt.x * 3.0); gl_FragColor = vec4(vec3(0.85, 0.9, 1.0) * uStage * (1.0 - 0.8 * uParty) * smoothstep(0.0, 0.35, side) * (0.34 - 0.2 * vAt.y) * haze, 0.0); }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;
  return mesh;
}

/* Fireworks under the roof. Each goes up at its own time, opens, and falls. */
function fireworks(glow, light) {
  const random = seeded(4);
  const [shells, sparks] = light ? [6, 60] : [14, 150];
  const way = []; const shell = [];
  for (let i = 0; i < shells; i += 1) for (let j = 0; j < sparks; j += 1) {
    const [up, turn, far] = [random() * 2 - 1, random() * Math.PI * 2, 0.75 + random() * 0.3];
    const flat = Math.sqrt(1 - up * up);
    way.push(Math.cos(turn) * flat * far, up * far, Math.sin(turn) * flat * far);
    shell.push(i, random());
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(way), 3));
  geometry.setAttribute("shell", new BufferAttribute(new Float32Array(shell), 2));
  const points = new Points(geometry, shade(glow, {
    ...ADD,
    uniforms: { uSky: glow.uSky },
    vertex: `attribute vec2 shell; uniform vec2 uSky; uniform float uPixels; varying vec3 vColor;
      void main() {
        float i = shell.x; float every = 5.2;
        float own = uSky.x - i * ${(5.2 / shells).toFixed(3)} * 0.9 - 0.15; float turn = floor(own / every); float age = own - turn * every;
        vec3 from = vec3((hash(i * 3.1 + turn) - 0.5) * 104.0, 33.0 + 12.0 * hash(i * 7.7 + turn * 1.3), ${(SCREEN.z + 16).toFixed(1)} + 62.0 * hash(i + turn * 2.1));
        float size = 8.0 + 6.0 * hash(i * 5.3 + turn);
        float open_ = 1.0 - exp(-age * 2.6);
        vec3 at = from + position * size * open_ - vec3(0.0, 2.1 * age * age, 0.0);
        float life = smoothstep(2.9, 0.7, age) * step(0.0, own) * uSky.y;
        float glitter = age > 1.1 ? 0.35 + 0.65 * step(0.5, hash(floor(uTime * 14.0) + shell.y * 90.0)) : 1.0;
        vColor = mix(paletteOf(i + turn) * 1.4 + 0.15, vec3(1.0, 0.85, 0.55), step(0.7, hash(i * 9.1 + turn)) * 0.8 + exp(-age * 7.0) * 0.6) * life * glitter;
        vec4 seen = viewMatrix * vec4(at, 1.0); gl_Position = life < 0.01 ? vec4(0.0, 0.0, 2.0, 1.0) : projectionMatrix * seen;
        gl_PointSize = clamp(0.95 * uPixels * projectionMatrix[1][1] / -seen.z, 2.0, 60.0);
      }`,
    fragment: "varying vec3 vColor; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vColor * (smoothstep(0.35, 0.1, r) + 0.45 * pow(max(1.0 - r, 0.0), 2.0)), 0.0); }",
  }));
  points.frustumCulled = false;
  points.renderOrder = 5;
  return points;
}

export function lights(glow, { light }) {
  const group = new Group();
  group.add(...beams(glow, light), fire(glow, light), confetti(glow, light), follow(glow), fireworks(glow, light));
  return group;
}

/*
  What falls through the open door on to the floor of the hall. It belongs to the
  hall's scene, stands in the door's own directions, and only adds light.
*/
export function spill(glow) {
  const uSwing = { value: 0 };
  const floor = [-0.85, 0.02, 0, 0.85, 0.02, 0, 2.1, 0.02, 3, -0.85, 0.02, 0, 2.1, 0.02, 3, -2.1, 0.02, 3];
  const sheets = [];
  for (const [x, y] of [[-0.8, 0], [-0.35, 0], [0.1, 0], [0.5, 0], [0.85, 0]]) sheets.push(x, y, 0, x * 2.3, y, 2.6, x * 2.3, 2.6, 2.6, x, y, 0, x * 2.3, 2.6, 2.6, x, 2.25, 0);
  const geometry = new BufferGeometry();
  const all = [...floor, ...sheets];
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(all), 3));
  geometry.setAttribute("air", new BufferAttribute(new Float32Array(all.length / 3).fill(1).fill(0, 0, 6), 1));
  const mesh = new Mesh(geometry, shade(glow, {
    ...ADD, bothSides: true,
    uniforms: { uSwing },
    vertex: "attribute float air; varying vec3 vAt; varying float vAir; void main() { vAt = position; vAir = air; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragment: `varying vec3 vAt; varying float vAir; uniform float uSwing;
      void main() {
        float shake = mix(0.55 + 0.45 * step(0.35, hash(floor(uTime * 9.0))), 0.8, uStill);
        vec3 color = mix(vec3(0.75, 0.55, 0.32) * 0.5 * shake, mix(uColors[0], uColors[1], 0.5 + 0.5 * sin(uBeat * 0.7854 + vAt.x)), uParty);
        float fall = pow(max(1.0 - vAt.z / mix(3.0, 2.6, vAir), 0.0), 1.6);
        float shape = vAir > 0.5 ? 0.05 * smoothstep(0.0, 0.5, vAt.y) * smoothstep(2.6, 1.6, vAt.y) : 0.5 * smoothstep(1.0, 0.7, abs(vAt.x) / (0.85 + vAt.z * 0.42));
        gl_FragColor = vec4(color * fall * shape * uSwing * (0.8 + 0.3 * uPulse), 0.0);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 7;
  mesh.visible = false;
  return { mesh, uSwing };
}

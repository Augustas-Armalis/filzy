import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Points, SphereGeometry } from "three";
import { seeded } from "@/pages/movie/theatre/parts";
import { BOWL, DANCER, EDGE, FIELD, GRAND, ringAt, standAt } from "@/pages/movie/theatre/stadium/doors";
import { NARROW, ROUND, spot } from "@/pages/movie/theatre/stadium/arena";
import { join, shade } from "@/pages/movie/theatre/stadium/glow";

/*
  The crowd. The field is one endless grid of places, and who stands where is
  worked out from the place itself. Round you they are little solid toys, further
  away the same people are flat dots shaped like somebody with their arms up, which
  from there nobody can tell. The stands are all dots, but for those by the passage.
*/
const PART = { body: 0, head: 1, left: 2, right: 3, phone: 4 };
const DRESS = /* glsl */ `
  vec3 dress(float seed) {
    float k = hash(seed + 0.37) * 7.0;
    return k < 1.0 ? vec3(0.9, 0.1, 0.12) : k < 2.0 ? vec3(0.95, 0.75, 0.1) : k < 3.0 ? vec3(0.1, 0.45, 0.9) : k < 4.0 ? vec3(0.92, 0.9, 0.88) : k < 5.0 ? vec3(0.1, 0.7, 0.35) : k < 6.0 ? vec3(0.95, 0.35, 0.65) : vec3(0.45, 0.2, 0.8);
  }
  vec3 skinOf(float seed) { return mix(vec3(0.95, 0.66, 0.48), vec3(0.3, 0.15, 0.09), hash(seed + 5.1)); }
  // Whoever is near something that has just come down jumps out of its way.
  float startled(vec2 at) { float far = distance(at, uHit.xy); return uHit.w * exp(-uHit.z * 1.6) * smoothstep(0.0, 1.0, uHit.z * 26.0 - far) * exp(-far * 0.28); }
`;
const grid = (pitch, across) => /* glsl */ `
  const float PITCH = ${pitch.toFixed(3)}; const float ACROSS = ${across.toFixed(1)};
  vec3 standing(vec2 cell) { return vec3((cell.x + (hash2(cell) - 0.5) * 0.8) * PITCH, ${FIELD.toFixed(1)}, ${BOWL.z.toFixed(1)} + (cell.y + (hash2(cell + 31.0) - 0.5) * 0.8) * PITCH); }
  float seedOf(vec2 cell) { return hash2(cell + 7.0); }
  bool taken(vec3 at) { return length(vec2(at.x / ${NARROW.toFixed(4)}, (at.z - ${BOWL.z.toFixed(1)}) / ${BOWL.long.toFixed(1)})) > 57.0 || distance(at.xz, STAR) < 10.2 || (at.z < ${(DANCER.z + 2).toFixed(1)} && abs(at.x) < 5.4) || at.z < ${(EDGE + 1).toFixed(1)}; }
  // The part of the grid that is solid: round you, and mostly ahead.
  vec2 corner() { vec2 ahead = -vec2(viewMatrix[0][2], viewMatrix[2][2]); return floor((cameraPosition.xz - vec2(0.0, ${BOWL.z.toFixed(1)})) / PITCH + ahead * ACROSS * 0.36 - ACROSS * 0.5); }
`;

function person() {
  const tag = (geometry, part) => {
    const flat = geometry.toNonIndexed(); flat.deleteAttribute("uv");
    flat.setAttribute("part", new BufferAttribute(new Float32Array(flat.attributes.position.count).fill(part), 1));
    return flat;
  };
  return join([
    tag(new CylinderGeometry(0.25, 0.17, 0.72, 7, 1).translate(0, 1.06, 0), PART.body),
    tag(new CylinderGeometry(0.16, 0.13, 0.72, 6, 1, true).translate(0, 0.36, 0), PART.body),
    tag(new SphereGeometry(0.21, 8, 6).translate(0, 1.64, 0), PART.head),
    // Arms point up from the shoulder, which is at nothing.
    tag(new BoxGeometry(0.11, 0.62, 0.11).translate(0, 0.31, 0), PART.left),
    tag(new BoxGeometry(0.11, 0.62, 0.11).translate(0, 0.31, 0), PART.right),
    tag(new BoxGeometry(0.17, 0.28, 0.03).translate(0, 0.72, 0), PART.phone),
  ]);
}

// Built in steps: whoever runs this stops wherever it says "yield", see show.js.
export function* crowd(glow, { light }) {
  const random = seeded(1987);
  const pitch = light ? 0.62 : 0.386;
  const across = light ? 38 : 78;
  const near = [];
  for (let i = 0; i < across; i += 1) for (let j = 0; j < across; j += 1) near.push(i, j, 0, -1);
  const GRID = grid(pitch, across);

  // The stands, one tier after the other, with a breath now and then.
  const tiers = [];
  const plans = light ? [[58.6, 78, 0.62, 0.66], [82.6, 120, 1, 0.86]] : [[58.4, 78, 0.32, 0.36], [82.4, 120, 0.44, 0.44]];
  for (const [from, to, deep, wide] of plans) {
    const far = [];
    let row = 0;
    for (let out = from; out < to; out += deep) {
      // The same room for everybody, on the long sides as at the ends.
      const gap = (turn) => wide / (out * Math.hypot(Math.cos(turn) * NARROW, Math.sin(turn) * BOWL.long));
      for (let turn = -ROUND + 0.02 + random() * gap(ROUND); turn < ROUND - 0.02; turn += gap(turn)) {
        if (random() < 0.08) continue;
        const [x, , z] = spot(out, turn, 0);
        // Stairs, and room in front of the passage.
        if (Math.abs((((turn * 9) % 1) + 1) % 1 - 0.5) < 0.014 || (Math.abs(x) < 2.3 && z > BOWL.z && out < 80)) continue;
        const y = standAt(out);
        const close = out < 80 && Math.hypot(x, z + 14) < (light ? 5 : 8.5);
        (close ? near : far).push(x + (random() - 0.5) * 0.08, y, z, random());
      }
      row += 1;
      if (row % 2 === 0) yield;
    }
    tiers.push(far);
  }

  const group = new Group();
  const base = person();
  const geometry = new InstancedBufferGeometry();
  for (const name of ["position", "normal", "part"]) geometry.setAttribute(name, base.attributes[name]);
  geometry.setAttribute("place", new InstancedBufferAttribute(new Float32Array(near), 4));
  geometry.instanceCount = near.length / 4;
  const people = new Mesh(geometry, shade(glow, {
    vertex: `uniform vec4 uHit; uniform float uPhones; ${DRESS} ${GRID}
      attribute float part; attribute vec4 place; varying vec3 vColor;
      mat2 turn(float a) { float c = cos(a); float s = sin(a); return mat2(c, -s, s, c); }
      void main() {
        vec3 feet = place.xyz; float own_ = place.w;
        if (own_ < 0.0) {
          vec2 low = corner(); vec2 cell = low + mod(place.xy - low, ACROSS);
          feet = standing(cell); own_ = seedOf(cell);
          if (taken(feet)) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
        }
        float seed = own_ * 97.0;
        float own = hash(seed); float mood = hash(seed + 1.0);
        float size = 0.92 + 0.3 * hash(seed + 2.0);
        float on = party(feet);
        float move = (1.0 - 0.85 * uStill) * on;
        // Everybody jumps a little early or late.
        float beat = uBeat + (own - 0.5) * 0.24;
        float hop = abs(sin(beat * 3.1416)) * (0.1 + 0.42 * mood) * move + startled(feet.xz) * 1.5;
        float sway = sin(beat * 1.5708 + feet.x * 0.15) * 0.16 * move + sin(uTime * 0.7 + own * 9.0) * 0.04;
        vec3 at = position; vec3 n = normal;
        if (part > 1.5) {
          float side = part < 2.5 ? -1.0 : 1.0;
          // In the dark many hold up a light. Later nearly everybody dances.
          bool phone = mood > mix(0.86, 0.45, uPhones * (1.0 - on));
          float lift = phone && side > 0.0 ? 0.1 : mood < 0.55 ? 0.35 + 0.35 * sin(beat * 3.1416 + own * 2.0) * move : mood < 0.7 ? 2.4 : 0.15 + 0.3 * sin(beat * 1.5708 + feet.x * 0.15) * move * side;
          lift = mix(phone && side > 0.0 ? 0.1 : 2.75, lift, on);
          if (part > 3.5 && !phone) at *= 0.0;
          at.xy = turn(side * lift) * at.xy; n.xy = turn(side * lift) * n.xy;
          at += vec3(side * 0.29, 1.32, 0.0);
        }
        at.xy = turn(sway * 0.6) * at.xy;
        at *= size;
        at.y += hop;
        // They all look at the stage.
        vec2 to = normalize(STAR - feet.xz);
        vec3 fwd = vec3(to.x, 0.0, to.y); vec3 right = vec3(-to.y, 0.0, to.x);
        vec3 world = feet + (right * at.x + vec3(0.0, at.y, 0.0) - fwd * at.z) / ${GRAND.toFixed(1)};
        vec3 face = normalize(right * n.x + vec3(0.0, n.y, 0.0) - fwd * n.z);
        vec3 color = part < 0.5 ? (position.y < 0.71 ? vec3(0.08, 0.09, 0.16) : dress(seed)) : part < 1.5 ? (position.y > 1.68 || position.z > 0.09 ? vec3(0.09, 0.05, 0.03) + 0.35 * step(0.8, own) * vec3(0.8, 0.45, 0.1) : skinOf(seed)) : skinOf(seed);
        vColor = part > 3.5 ? vec3(1.6, 1.7, 1.9) : color * lit(world, face) * (0.35 + 0.65 * smoothstep(0.0, 1.3, at.y));
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
      }`,
    fragment: "varying vec3 vColor; void main() { gl_FragColor = vec4(finish(vColor), 1.0); }",
  }));
  people.frustumCulled = false;
  group.add(people);

  const flat = (onGrid) => shade(glow, {
    vertex: `uniform vec4 uHit; uniform float uPhones; ${DRESS} ${onGrid ? GRID : ""}
      attribute float seed; uniform float uPixels; varying float vBack; varying vec3 vShirt; varying vec3 vSkin; varying vec3 vArms;
      void main() {
        vec3 feet = position; float s = seed;
        ${onGrid ? `
        feet = standing(position.xz); s = seedOf(position.xz);
        vec2 low = corner(); vec2 in_ = position.xz - low;
        if (all(greaterThanEqual(in_, vec2(0.0))) && all(lessThan(in_, vec2(ACROSS)))) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); gl_PointSize = 0.0; return; }` : ""}
        s *= 97.0; float own = hash(s); float on = party(feet); float move = (1.0 - 0.85 * uStill) * on;
        float beat = uBeat + (own - 0.5) * 0.3;
        // A wave goes round the stadium now and then.
        float angle = atan(feet.x, feet.z - ${BOWL.z.toFixed(1)});
        float wave = smoothstep(0.35, 0.0, abs(angle - (mod(uBeat, 32.0) / 6.0 - 2.7))) * move;
        vec3 at = feet + vec3(0.0, 0.26 + (abs(sin(beat * 3.1416)) * 0.12 * hash(s + 1.0) + wave * 0.2) * (0.3 + 0.7 * move) * step(0.01, move) + startled(feet.xz) * 0.4, 0.0);
        vec3 light = lit(at, normalize(vec3(-feet.x, 60.0, STAR.y - feet.z)));
        // From behind you see them against the light, and only their hair.
        vec2 seenFrom = normalize(cameraPosition.xz - feet.xz + 0.001);
        vBack = smoothstep(0.35, -0.35, dot(seenFrom, normalize(STAR - feet.xz)));
        light *= mix(1.05, 0.78, vBack);
        vShirt = finish(dress(s) * light); vSkin = finish(skinOf(s) * light);
        float dark = uPhones * (1.0 - on);
        float held = step(mix(0.95, 0.62, dark), hash(s + 3.0)) * (0.5 + 0.5 * sin(uTime * (0.6 + own) + own * 40.0)) * mix(1.0, smoothstep(own - 0.05, own + 0.05, uPhones * 1.1), dark);
        vArms = vec3(max(wave, step(0.4, hash(s + 4.0)) * on), sin(beat * 1.5708) * 0.12 * move, held);
        vec4 seen = viewMatrix * vec4(at, 1.0);
        gl_Position = projectionMatrix * seen;
        gl_PointSize = clamp(0.62 * uPixels * projectionMatrix[1][1] / -seen.z, 2.5, 256.0);
      }`,
    fragment: `varying float vBack; varying vec3 vShirt; varying vec3 vSkin; varying vec3 vArms;
      void main() {
        vec2 p = vec2(gl_PointCoord.x - 0.5, 0.5 - gl_PointCoord.y);
        p.x -= vArms.y * (p.y + 0.5) * 0.5;
        float head = length(p - vec2(0.0, 0.12)) - 0.105;
        vec2 q = abs(p - vec2(0.0, -0.24)) - vec2(0.1, 0.18); float body = length(max(q, 0.0)) - 0.05;
        // Two arms, up or down.
        vec2 a = vec2(abs(p.x), p.y) - vec2(0.13, -0.06); vec2 way = vArms.x > 0.5 ? vec2(0.36, 0.93) : vec2(0.35, -0.94);
        float along = clamp(dot(a, way), 0.0, 0.36); float arm = length(a - way * along) - 0.035;
        float light = vArms.z * smoothstep(0.13, 0.0, length(p - vec2(0.27, 0.33)));
        float all_ = min(min(head, body), arm);
        if (all_ > 0.0 && light < 0.05) discard;
        vec3 color = body < min(head, arm) ? vShirt : vSkin;
        if (head < 0.0 && p.y > 0.14 - 0.3 * step(0.5, vBack)) color *= 0.25;
        color *= 0.55 + 0.45 * smoothstep(-0.45, 0.1, p.y);
        gl_FragColor = vec4(mix(all_ > 0.0 ? vec3(0.0) : color, vec3(0.9, 0.95, 1.0), clamp(light * 1.8, 0.0, 1.0)), 1.0);
      }`,
  });
  const dots = (at, seeds, material) => {
    const made = new BufferGeometry();
    made.setAttribute("position", new BufferAttribute(at, 3));
    if (seeds) made.setAttribute("seed", new BufferAttribute(seeds, 1));
    const mesh = new Points(made, material);
    mesh.frustumCulled = false;
    group.add(mesh);
  };
  let count = 0;
  const seated = flat(false);
  for (const far of tiers) {
    const many = far.length / 4;
    const at = new Float32Array(many * 3); const seeds = new Float32Array(many);
    for (let i = 0; i < many; i += 1) { at[i * 3] = far[i * 4]; at[i * 3 + 1] = far[i * 4 + 1]; at[i * 3 + 2] = far[i * 4 + 2]; seeds[i] = far[i * 4 + 3]; }
    dots(at, seeds, seated);
    yield;
    count += many;
  }
  yield;
  const cells = [];
  const reach = Math.ceil(57 / pitch);
  const down = Math.ceil(reach * BOWL.long);
  for (let i = -reach; i <= reach; i += 1) {
    for (let j = -down; j <= down; j += 1) {
      const [x, z] = [i * pitch, BOWL.z + j * pitch];
      if (z > EDGE + 1.4 && ringAt(x, z) < 56.6 && Math.hypot(x - DANCER.x, z - DANCER.z) > 10.5 && !(z < DANCER.z + 2 && Math.abs(x) < 5.6)) cells.push(i, 0, j);
    }
    if (i % 24 === 0) yield;
  }
  dots(new Float32Array(cells), null, flat(true));
  return { group, count: count + cells.length / 3 };
}

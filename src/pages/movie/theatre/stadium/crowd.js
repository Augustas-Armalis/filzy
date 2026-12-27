import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Points, SphereGeometry } from "three";
import { seeded } from "@/pages/movie/theatre/parts";
import { BOWL, DANCER, FIELD, standAt } from "@/pages/movie/theatre/stadium/doors";
import { NARROW, ROUND, spot } from "@/pages/movie/theatre/stadium/arena";
import { join, shade } from "@/pages/movie/theatre/stadium/glow";

/*
  The crowd. On the field and near the door people are little solid toys, all one
  drawing, jumping in the shader. In the stands they are flat dots shaped like
  somebody with their arms up, which from there nobody can tell.
*/
const PART = { body: 0, head: 1, left: 2, right: 3, phone: 4 };
const DRESS = /* glsl */ `
  vec3 dress(float seed) {
    float k = hash(seed + 0.37) * 7.0;
    return k < 1.0 ? vec3(0.9, 0.1, 0.12) : k < 2.0 ? vec3(0.95, 0.75, 0.1) : k < 3.0 ? vec3(0.1, 0.45, 0.9) : k < 4.0 ? vec3(0.92, 0.9, 0.88) : k < 5.0 ? vec3(0.1, 0.7, 0.35) : k < 6.0 ? vec3(0.95, 0.35, 0.65) : vec3(0.45, 0.2, 0.8);
  }
  vec3 skinOf(float seed) { return mix(vec3(0.95, 0.66, 0.48), vec3(0.3, 0.15, 0.09), hash(seed + 5.1)); }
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

export function crowd(glow, { light }) {
  const random = seeded(1987);
  const near = [];
  const far = [];
  const pitch = light ? 1.95 : 1.12;
  for (let x = -50; x < 50; x += pitch) for (let z = -116; z < -29; z += pitch) {
    const [px, pz] = [x + (random() - 0.5) * pitch * 0.8, z + (random() - 0.5) * pitch * 0.8];
    if (Math.hypot(px / NARROW, pz - BOWL.z) > 56.4 || Math.hypot(px, pz - DANCER.z) < 11.4 || (pz < -110 && Math.abs(px) < 7)) continue;
    near.push(px, FIELD, pz, random());
  }
  const rows = [];
  for (let out = 58.5; out < 78; out += 1) rows.push(out);
  for (let out = 83; out < 120; out += 2) rows.push(out);
  for (const out of rows) {
    const gap = (light ? 1.25 : 0.72) / (out * NARROW);
    for (let turn = -ROUND + 0.02; turn < ROUND - 0.02; turn += gap) {
      if (random() < 0.1) continue;
      const [x, , z] = spot(out, turn, 0);
      // Stairs, and room in front of the passage.
      if (Math.abs(((turn * 9) % 1 + 1) % 1 - 0.5) < 0.02 || (Math.abs(x) < 2.6 && out < 80)) continue;
      const y = out > 80 ? standAt(out - 0.999) : standAt(Math.floor(out));
      const close = Math.hypot(x, z + 14) < (light ? 10 : 19) && out < 80;
      (close ? near : far).push(x + (random() - 0.5) * 0.2, y, z, random());
    }
  }

  const group = new Group();
  const base = person();
  const geometry = new InstancedBufferGeometry();
  for (const name of ["position", "normal", "part"]) geometry.setAttribute(name, base.attributes[name]);
  geometry.setAttribute("place", new InstancedBufferAttribute(new Float32Array(near), 4));
  geometry.instanceCount = near.length / 4;
  const people = new Mesh(geometry, shade(glow, {
    vertex: `${DRESS}
      attribute float part; attribute vec4 place; varying vec3 vColor;
      mat2 turn(float a) { float c = cos(a); float s = sin(a); return mat2(c, -s, s, c); }
      void main() {
        float seed = place.w * 97.0;
        float own = hash(seed); float mood = hash(seed + 1.0);
        float size = 0.92 + 0.3 * hash(seed + 2.0);
        float move = 1.0 - 0.85 * uStill;
        // Everybody jumps a little early or late.
        float beat = uBeat + (own - 0.5) * 0.24;
        float hop = abs(sin(beat * 3.1416)) * (0.1 + 0.42 * mood) * move;
        float sway = sin(beat * 1.5708 + place.x * 0.05) * 0.16 * move;
        vec3 at = position; vec3 n = normal;
        if (part > 1.5) {
          float side = part < 2.5 ? -1.0 : 1.0;
          bool phone = mood > 0.86;
          float lift = phone && side > 0.0 ? 0.1 : mood < 0.55 ? 0.35 + 0.35 * sin(beat * 3.1416 + own * 2.0) * move : mood < 0.7 ? 2.4 : 0.15 + 0.3 * sin(beat * 1.5708 + place.x * 0.05) * move * side;
          if (part > 3.5 && !phone) at *= 0.0;
          at.xy = turn(side * lift) * at.xy; n.xy = turn(side * lift) * n.xy;
          at += vec3(side * 0.29, 1.32, 0.0);
        }
        at.xy = turn(sway * 0.6) * at.xy;
        at *= size;
        at.y += hop;
        // They all look at the stage.
        vec2 to = normalize(vec2(${DANCER.x.toFixed(1)}, ${DANCER.z.toFixed(1)}) - place.xz);
        vec3 fwd = vec3(to.x, 0.0, to.y); vec3 right = vec3(-to.y, 0.0, to.x);
        vec3 world = place.xyz + right * at.x + vec3(0.0, at.y, 0.0) - fwd * at.z;
        vec3 face = normalize(right * n.x + vec3(0.0, n.y, 0.0) - fwd * n.z);
        vec3 color = part < 0.5 ? (position.y < 0.71 ? vec3(0.08, 0.09, 0.16) : dress(seed)) : part < 1.5 ? (position.y > 1.68 || position.z > 0.09 ? vec3(0.09, 0.05, 0.03) + 0.35 * step(0.8, own) * vec3(0.8, 0.45, 0.1) : skinOf(seed)) : skinOf(seed);
        vColor = part > 3.5 ? vec3(1.6, 1.7, 1.9) : color * lit(world, face) * (0.35 + 0.65 * smoothstep(0.0, 1.3, at.y));
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
      }`,
    fragment: "varying vec3 vColor; void main() { gl_FragColor = vec4(finish(vColor), 1.0); }",
  }));
  people.frustumCulled = false;

  const dots = new BufferGeometry();
  dots.setAttribute("position", new BufferAttribute(new Float32Array(far.filter((_, index) => index % 4 < 3)), 3));
  dots.setAttribute("seed", new BufferAttribute(new Float32Array(far.filter((_, index) => index % 4 === 3)), 1));
  const stands = new Points(dots, shade(glow, {
    vertex: `${DRESS}
      attribute float seed; uniform float uPixels; varying vec3 vShirt; varying vec3 vSkin; varying vec3 vArms;
      void main() {
        float s = seed * 97.0; float own = hash(s); float move = 1.0 - 0.85 * uStill;
        float beat = uBeat + (own - 0.5) * 0.3;
        // A wave goes round the stadium now and then.
        float angle = atan(position.x, position.z + 86.0);
        float wave = smoothstep(0.35, 0.0, abs(angle - (mod(uBeat, 32.0) / 6.0 - 2.7))) * move;
        vec3 at = position + vec3(0.0, 0.85 + abs(sin(beat * 3.1416)) * 0.28 * hash(s + 1.0) * move + wave * 0.5, 0.0);
        vec3 light = lit(at, normalize(vec3(-position.x, 60.0, -112.0 - position.z)));
        vShirt = finish(dress(s) * light); vSkin = finish(skinOf(s) * light);
        float held = step(0.93, hash(s + 3.0)) * (0.5 + 0.5 * sin(uTime * (0.6 + own) + own * 40.0));
        vArms = vec3(max(wave, step(0.4, hash(s + 4.0))), sin(beat * 1.5708) * 0.12 * move, held);
        vec4 seen = viewMatrix * modelMatrix * vec4(at, 1.0);
        gl_Position = projectionMatrix * seen;
        gl_PointSize = min(1.9 * uPixels * projectionMatrix[1][1] / -seen.z, 256.0);
      }`,
    fragment: `varying vec3 vShirt; varying vec3 vSkin; varying vec3 vArms;
      void main() {
        vec2 p = vec2(gl_PointCoord.x - 0.5, 0.5 - gl_PointCoord.y);
        p.x -= vArms.y * (p.y + 0.5) * 0.5;
        float head = length(p - vec2(0.0, 0.12)) - 0.105;
        vec2 q = abs(p - vec2(0.0, -0.24)) - vec2(0.1, 0.18); float body = length(max(q, 0.0)) - 0.05;
        // Two arms, up or down.
        vec2 a = vec2(abs(p.x), p.y) - vec2(0.13, -0.06); vec2 way = vArms.x > 0.5 ? vec2(0.36, 0.93) : vec2(0.35, -0.94);
        float along = clamp(dot(a, way), 0.0, 0.36); float arm = length(a - way * along) - 0.035;
        float light = vArms.z * smoothstep(0.09, 0.0, length(p - vec2(0.27, 0.33)));
        float all = min(min(head, body), arm);
        if (all > 0.0 && light < 0.05) discard;
        vec3 color = body < min(head, arm) ? vShirt : vSkin;
        if (head < 0.0 && p.y > 0.14) color *= 0.25;
        gl_FragColor = vec4(mix(all > 0.0 ? vec3(0.0) : color, vec3(0.9, 0.95, 1.0), clamp(light * 1.6, 0.0, 1.0)), 1.0);
      }`,
  }));
  stands.frustumCulled = false;
  group.add(people, stands);
  return { group, count: (near.length + far.length) / 4 };
}

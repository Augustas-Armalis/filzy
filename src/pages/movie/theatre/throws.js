import { BoxGeometry, BufferAttribute, CylinderGeometry, DynamicDrawUsage, Euler, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Quaternion, ShaderMaterial, SphereGeometry, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { floorAt, hallDepth, polishedTo, rowZ, seatNear, seatX, stageOf } from "@/pages/movie/theatre/rooms";
import { FINISH } from "@/pages/movie/theatre/surfaces";

/*
  Everything that gets thrown: a handful of popcorn, a full drink, a slipper. A
  throw always spreads the same way, so everybody in the hall sees it fly, bounce
  and land alike. A drink spills on its way and bursts where it hits. Your own
  drink and slipper come up into your hand first, then they go.
*/
export const KINDS = ["popcorn", "drink", "slipper"];
const HANDFUL = Array.from({ length: 16 }, (_, index) => {
  const wild = (step) => { const value = Math.sin((index + 1) * step) * 43758.5453; return value - Math.floor(value); };
  return { side: (wild(12.98) - 0.5) * 0.2, up: (wild(78.23) - 0.45) * 0.17, speed: 9.6 + wild(37.71) * 4.6, size: 0.8 + wild(93.98) * 0.55, late: wild(21.13) * 0.05 };
});
const LIMIT = { corn: 260, cup: 14, slipper: 14, drop: 240, ice: 60 };
const WIND = 0.3;

const VERTEX = /* glsl */ `
  attribute vec3 tone;
  varying vec3 vAt;
  varying vec3 vFace;
  varying vec3 vTone;
  void main() {
    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vAt = world.xyz;
    vTone = tone;
    vFace = mat3(instanceMatrix) * normal;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;
const FRAGMENT = /* glsl */ `
  ${FINISH}
  uniform vec3 uZone[6];
  uniform float uGlow;
  uniform float uHouse;
  uniform float uShine;
  uniform vec3 uLampColor;
  uniform vec3 uScreen;
  varying vec3 vAt;
  varying vec3 vFace;
  varying vec3 vTone;
  void main() {
    vec3 n = normalize(vFace);
    vec3 eye = normalize(cameraPosition - vAt);
    vec3 all = vec3(0.0);
    for (int i = 0; i < 6; i++) all += uZone[i];
    vec3 to = vec3(0.0, uScreen.z, 0.0) - vAt;
    float far = dot(to, to);
    vec3 way = to * inversesqrt(far);
    float area = uScreen.x * uScreen.y;
    vec3 screen = all / 6.0 * (0.35 + 0.65 * max(dot(n, way), 0.0)) * area / (3.1416 * far + area * 0.3) * 1.5 * uGlow;
    vec3 lit = screen + uLampColor * uHouse * (0.5 + 0.3 * n.y) * 0.42 + 0.07;
    float glint = pow(max(dot(n, normalize(way + eye)), 0.0), 40.0) * uShine;
    gl_FragColor = vec4(finish(vTone * lit + glint * (screen * 3.0 + uLampColor * uHouse * 0.4 + 0.05)), 1.0);
  }
`;

// "paint" gives every corner its colour.
const painted = (geometry, paint) => {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  flat.deleteAttribute("uv");
  const { array, count } = flat.attributes.position;
  const tones = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) tones.set(typeof paint === "function" ? paint(array[i * 3], array[i * 3 + 1], array[i * 3 + 2]) : paint, i * 3);
  flat.setAttribute("tone", new BufferAttribute(tones, 3));
  return flat;
};
const joined = (parts) => { const merged = mergeGeometries(parts); parts.forEach((part) => part.dispose()); return merged; };

// A popped kernel: a few lumps round a darker heart.
const corn = () => joined([[0, 0, 0, 0.02], [0.017, 0.007, 0.004, 0.017], [-0.013, 0.01, 0.009, 0.018], [0.003, 0.015, -0.014, 0.016], [-0.004, -0.009, 0.013, 0.014]].map(([x, y, z, size], index) => painted(new IcosahedronGeometry(size, 1).translate(x, y, z), index ? [0.95, 0.87, 0.64] : [0.72, 0.42, 0.1])));
const cup = () => {
  const stripes = (x, y, z) => (Math.sin(Math.atan2(x, z) * 9) > 0 ? [0.62, 0.012, 0.02] : [0.86, 0.84, 0.8]);
  return joined([
    painted(new CylinderGeometry(0.052, 0.037, 0.15, 27, 1), stripes),
    painted(new CylinderGeometry(0.056, 0.056, 0.012, 24).translate(0, 0.08, 0), [0.82, 0.82, 0.82]),
    painted(new CylinderGeometry(0.0052, 0.0052, 0.13, 8).rotateZ(-0.2).translate(0.012, 0.13, 0), [0.75, 0.03, 0.04]),
  ]);
};
const slipper = () => joined([
  painted(new SphereGeometry(0.07, 18, 10).scale(0.74, 0.2, 1.9), (x, y) => (y < 0 ? [0.05, 0.04, 0.04] : [0.75, 0.6, 0.42])),
  painted(new SphereGeometry(0.066, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.86, 0.95, 1.05).translate(0, 0.002, -0.052), [0.72, 0.1, 0.24]),
  painted(new SphereGeometry(0.026, 12, 8).translate(0, 0.066, -0.075), [0.92, 0.88, 0.82]),
]);

const matrix = new Matrix4();
const spun = new Quaternion();
const euler = new Euler();
const where = new Vector3();
const scale = new Vector3();

export class Throws {
  constructor(shared) {
    const shares = Object.fromEntries(["uZone", "uGlow", "uHouse", "uLampColor", "uScreen", "uPresence", "uTime"].map((name) => [name, shared[name]]));
    const material = (shine) => new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...shares, uShine: { value: shine } } });
    const shapes = {
      corn: [corn(), 0.05], cup: [cup(), 0.6], slipper: [slipper(), 0.05],
      drop: [painted(new IcosahedronGeometry(0.017, 1), [0.16, 0.05, 0.018]), 2.4],
      ice: [painted(new BoxGeometry(0.03, 0.03, 0.03), [0.7, 0.78, 0.82]), 2.4],
    };
    this.group = new Group();
    this.meshes = Object.fromEntries(Object.entries(shapes).map(([name, [geometry, shine]]) => {
      const mesh = new InstancedMesh(geometry, material(shine), LIMIT[name]);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false; mesh.visible = false; mesh.count = 0;
      this.group.add(mesh);
      return [name, mesh];
    }));
    this.list = [];
  }

  add(name, thing) {
    const same = this.list.filter((known) => known.name === name);
    if (same.length >= LIMIT[name]) this.list.splice(this.list.indexOf(same[0]), 1);
    const added = { name, size: 1, age: 0, wait: 0, still: false, hit: new Set(), turn: [0, 0, 0], roll: [0, 0, 0], round: 0.03, bounce: 0.3, ...thing };
    this.list.push(added);
    return added;
  }

  // From where, which way (as the camera turns: left and up are positive), whose hand, and what.
  // "out" is for a throw in the open, see stadium/doorway.js: it goes much further and grows on its way.
  toss({ from, yaw, pitch, by, kind = 0, own = false, out = false }) {
    const far = out ? 4.4 : 1;
    const go = (side, up, speed) => { const [turn, rise] = [yaw + side, Math.min(1.45, pitch + up)]; speed *= far; return { vx: -Math.sin(turn) * Math.cos(rise) * speed, vy: Math.sin(rise) * speed, vz: -Math.cos(turn) * Math.cos(rise) * speed }; };
    // Out of the right hand, a little ahead of the eyes and below them.
    const hand = { x: from.x + Math.cos(yaw) * 0.2 - Math.sin(yaw) * 0.25, y: from.y - 0.13, z: from.z - Math.sin(yaw) * 0.2 - Math.cos(yaw) * 0.25 };
    if (kind === 0) {
      HANDFUL.forEach(({ side, up, speed, size, late }, index) => this.add("corn", { ...hand, ...go(side, up + 0.12, speed), by, kind, own, out, size, wait: late, flying: true, turn: [index, index * 2, index * 3], roll: [9 + side * 60, 7, 11 - up * 50], round: 0.02 }));
      return;
    }
    this.add(kind === 1 ? "cup" : "slipper", {
      ...hand, by, kind, own, out, wait: own ? WIND : 0.18, aim: { yaw, pitch, speed: 11.5 }, go,
      turn: [0, yaw, 0], roll: kind === 1 ? [-9, 2, 3] : [-14, 1, 5], round: kind === 1 ? 0.05 : 0.03, bounce: kind === 1 ? 0.35 : 0.42, full: kind === 1,
    });
  }

  // Seats count as ground, so things end up in laps. Between them it is a long way down.
  ground(room, x, z) {
    const { rows, rowPitch, first, curve, pitch } = room.seats;
    const row = (z + curve * x * x - first) / rowPitch;
    if (row < -0.7) return z < polishedTo(room) ? stageOf(room) : 0;
    const at = Math.max(0, Math.min(rows - 1, Math.round(row)));
    const near = seatNear(room, x, z);
    const chair = seatX(room, near.seat);
    const over = Math.abs(chair - x) < pitch * 0.62 && Math.abs(rowZ(room, at, x) - z) < 0.42;
    return floorAt(room, at) + (over ? 0.5 : 0);
  }

  burst({ x, y, z, vx, vy, vz, out, size: big }, count) {
    const wide = out ? 3.2 : 1;
    for (let i = 0; i < count; i += 1) {
      const [turn, lift, far] = [Math.random() * Math.PI * 2, Math.random(), (0.8 + Math.random() * 2.6) * wide];
      const ice = i % 5 === 0;
      this.add(ice ? "ice" : "drop", { x, y, z, vx: vx * 0.16 + Math.cos(turn) * far, vy: Math.max(0, vy) * 0.2 + (0.8 + lift * 2.6) * wide, vz: vz * 0.16 + Math.sin(turn) * far, out, size: (0.55 + Math.random() * (ice ? 0.5 : 1)) * (out ? big : 1), roll: [8, 5, 7], round: 0.012, bounce: ice ? 0.4 : 0, brief: !ice });
    }
  }

  step(delta, room, camera, heads, onHit, onLand, beyond = null) {
    if (!this.list.length) return false;
    const targets = this.list.some((thing) => !thing.still && thing.kind != null) ? heads() : [];
    const [half, deep] = [room.room.width / 2 - 0.2, hallDepth(room) - 0.2];
    const time = Math.min(delta, 0.05);
    // What flies out there ends with it.
    if (!beyond?.show) this.list = this.list.filter((thing) => !thing.out);
    for (const thing of [...this.list]) {
      if (thing.wait > 0) {
        thing.wait -= time;
        if (thing.own && thing.aim) {
          // Up into view in your right hand, then back over the shoulder.
          const up = 1 - Math.max(0, thing.wait) / WIND;
          const rise = Math.min(1, up / 0.6);
          where.set(0.24, -0.42 + 0.26 * (1 - (1 - rise) ** 3), -0.62 + 0.2 * Math.max(0, up - 0.6) / 0.4).applyQuaternion(camera.quaternion).add(camera.position);
          thing.x = where.x; thing.y = where.y; thing.z = where.z;
          thing.turn = [camera.rotation.x + 0.7 * Math.max(0, up - 0.6), camera.rotation.y, 0];
        }
        if (thing.wait > 0) continue;
        if (thing.aim) Object.assign(thing, thing.go(0, 0.14, thing.aim.speed), { flying: true });
        continue;
      }
      thing.age += time;
      if (thing.still) continue;
      const drag = Math.exp(-time * (thing.name === "corn" ? 0.85 : 0.25));
      thing.vy -= 9.8 * time;
      thing.vx *= drag; thing.vz *= drag;
      thing.x += thing.vx * time; thing.y += thing.vy * time; thing.z += thing.vz * time;
      thing.turn = thing.turn.map((value, axis) => value + thing.roll[axis] * time);
      if (thing.out && thing.kind != null) thing.size = Math.min([24, 17, 15][thing.kind], thing.size + time * [20, 13, 11][thing.kind]);
      // It spills all the way.
      if (thing.full && thing.age > 0.05 && Math.random() < time * 55) this.add("drop", { x: thing.x, y: thing.y, z: thing.z, vx: thing.vx * 0.72 + (Math.random() - 0.5), vy: thing.vy * 0.7 + Math.random(), vz: thing.vz * 0.72 + (Math.random() - 0.5), out: thing.out, size: (0.5 + Math.random() * 0.8) * (thing.out ? thing.size : 1), round: 0.012, bounce: 0, brief: true });
      const spill = () => { if (!thing.full) return; thing.full = false; this.burst(thing, 34); };
      if (thing.out) {
        const hit = beyond.meet(thing);
        if (hit) { spill(); if (!thing.landed) { thing.landed = true; } }
      }
      const wall = !thing.out && (Math.abs(thing.x) > half || thing.z < 0.15 || thing.z > deep);
      if (wall && Math.abs(thing.x) > half) { thing.x = Math.sign(thing.x) * half; thing.vx *= -0.3; }
      if (wall && thing.z < 0.15) { thing.z = 0.15; thing.vz *= -0.3; } else if (wall && thing.z > deep) { thing.z = deep; thing.vz *= -0.3; }
      if (wall && thing.kind) { if (!thing.landed) { thing.landed = true; onLand?.(thing); } spill(); }
      if (thing.kind != null) for (const head of targets) {
        if (thing.hit.has(head.id) || (head.id === thing.by && thing.age < 0.6)) continue;
        const [dx, dy, dz] = [thing.x - head.x, thing.y - head.y, thing.z - head.z];
        const far = Math.hypot(dx, dy, dz);
        if (far > 0.2 + thing.round) continue;
        thing.hit.add(head.id);
        onHit?.(head, thing);
        const into = (thing.vx * dx + thing.vy * dy + thing.vz * dz) / (far || 1);
        if (into < 0) { thing.vx -= (1.5 * into * dx) / far; thing.vy -= (1.5 * into * dy) / far; thing.vz -= (1.5 * into * dz) / far; }
        thing.vx *= 0.5; thing.vz *= 0.5;
        spill();
      }
      const ground = (thing.out ? beyond.floor(thing) : this.ground(room, thing.x, thing.z)) + thing.round * (thing.out ? thing.size : 1);
      if (thing.y < ground) {
        thing.y = ground;
        if (thing.kind && !thing.landed) { thing.landed = true; if (thing.out) beyond.landed(thing); else onLand?.(thing); }
        spill();
        if (thing.bounce && thing.vy < -1.6) { thing.vy *= -thing.bounce; thing.vx *= 0.55; thing.vz *= 0.55; thing.roll = thing.roll.map((value) => value * 0.6); } else {
          thing.still = true; thing.age = 0;
          if (thing.name === "drop") thing.flat = true;
          if (thing.name === "cup") thing.turn = [Math.PI / 2, thing.turn[1], 0];
          if (thing.name === "slipper") thing.turn = [0, thing.turn[1], 0];
        }
      }
    }
    // Swept up after a while.
    const stay = (thing) => (thing.brief ? 2.4 : 8);
    this.list = this.list.filter((thing) => !thing.still || thing.age < stay(thing));
    const counts = Object.fromEntries(Object.keys(this.meshes).map((name) => [name, 0]));
    for (const thing of this.list) {
      if (thing.wait > 0 && !(thing.own && thing.aim)) continue;
      const size = thing.size * (thing.still ? Math.min(1, stay(thing) - thing.age) : 1);
      spun.setFromEuler(euler.set(...thing.turn, "YXZ"));
      scale.set(size * (thing.flat ? 1.7 : 1), size * (thing.flat ? 0.18 : 1), size * (thing.flat ? 1.7 : 1));
      if (thing.flat) spun.identity();
      this.meshes[thing.name].setMatrixAt(counts[thing.name], matrix.compose(where.set(thing.x, thing.y, thing.z), spun, scale));
      counts[thing.name] += 1;
    }
    for (const [name, mesh] of Object.entries(this.meshes)) { mesh.count = counts[name]; mesh.visible = counts[name] > 0; mesh.instanceMatrix.needsUpdate = true; }
    return true;
  }

  dispose() { for (const mesh of Object.values(this.meshes)) { mesh.geometry.dispose(); mesh.material.dispose(); } }
}

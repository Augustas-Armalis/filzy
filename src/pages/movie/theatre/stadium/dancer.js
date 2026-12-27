import { BufferAttribute, CapsuleGeometry, ConeGeometry, CylinderGeometry, Group, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, LatheGeometry, Matrix4, Mesh, SphereGeometry, TorusGeometry, Vector2, Vector3 } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { DANCER, DUCKS, EDGE, FIELD } from "@/pages/movie/theatre/stadium/doors";
import { DECK } from "@/pages/movie/theatre/stadium/arena";
import { join, paint, shade, TOY, vinyl } from "@/pages/movie/theatre/stadium/glow";

/*
  The star of the evening: a vinyl toy, made up for this, as tall as a house of
  twelve floors, with a quiff, tiny sunglasses and a coat that flaps. Its moves are a handful of
  poses worked out from the beat, each blending into the next.
*/
const SKIN = [0.93, 0.62, 0.45];
const HAIR = [0.95, 0.28, 0.03];
const COAT = [0.72, 0.5, 0.27];
const DARK = [0.035, 0.035, 0.05];
const WHITE = [0.92, 0.9, 0.86];
const RED = [0.8, 0.04, 0.06];
const SIZE = 5.9;

const ball = (r, x, y, z, scale = [1, 1, 1], cuts = [22, 16]) => new SphereGeometry(r, ...cuts).scale(...scale).translate(x, y, z);
const block = (w, h, d, r, x, y, z) => new RoundedBoxGeometry(w, h, d, 3, r).translate(x, y, z);
const limb = (r, long) => new CapsuleGeometry(r, long, 6, 14).translate(0, -long / 2, 0);

const NAMES = ["x", "y", "turn", "lean", "bow", "hips", "head", "nod", "tilt", "aLx", "aLz", "eL", "aRx", "aRz", "eR", "lL", "kL", "lR", "kR", "oL", "oR", "sing"];
const base = () => Object.fromEntries(NAMES.map((name) => [name, 0]));
const wave = (beat, every = 2) => Math.sin((beat / every) * Math.PI * 2);
const smooth = (value) => { const v = Math.max(0, Math.min(1, value)); return v * v * (3 - 2 * v); };
// From one side to the other, with a little rest on each beat.
const step = (beat) => { const whole = Math.floor(beat); const go = smooth((beat - whole) * 1.7); return (whole % 2 ? 1 - go : go) * 2 - 1; };

export const MOVES = [
  // Side to side, fists at the chest. The one everybody knows.
  (b) => { const s = step(b); const dip = Math.abs(Math.sin(b * Math.PI)); return { x: s * 0.16, y: -0.03 * dip, lean: -s * 0.1, hips: s * 0.35, head: s * 0.3, nod: 0.08 * dip, tilt: s * 0.12, aLx: -0.75 + s * 0.35, aLz: 0.35, eL: -1.9, aRx: -0.75 - s * 0.35, aRz: 0.35, eR: -1.9, lL: -0.12 - 0.12 * s, kL: 0.3 + 0.25 * s, lR: -0.12 + 0.12 * s, kR: 0.3 - 0.25 * s, oL: 0.14, oR: 0.14 }; },
  // Point at the sky, point at the floor.
  (b) => { const up = smooth((step(b / 2) + 1) / 2); const d = Math.abs(Math.sin(b * Math.PI)); return { y: -0.04 * d, lean: 0.16 - 0.3 * up, hips: 0.4 - 0.8 * up, head: 0.35 - 0.8 * up, nod: 0.25 - 0.5 * up, aRx: -0.5 * (1 - up), aRz: -0.65 + 3.35 * up, eR: -0.25, aLx: 0.3, aLz: 0.75, eL: -2, lL: 0, kL: 0.2 * d, lR: -0.15, kR: 0.3 + 0.3 * d, oL: 0.32, oR: 0.2 }; },
  // Running on the spot.
  (b) => { const s = wave(b); const c = Math.abs(Math.cos(b * Math.PI)); return { y: 0.14 * c, bow: 0.14, nod: -0.05, aLx: s * 1.15, aLz: 0.18, eL: -1.55, aRx: -s * 1.15, aRz: 0.18, eR: -1.55, lL: -0.45 - s * 0.7, kL: 0.8 + s * 0.65, lR: -0.45 + s * 0.7, kR: 0.8 - s * 0.65, turn: 0.35 * Math.sin(b * 0.4) }; },
  // A robot that needs oil.
  (b) => { const w = Math.floor(b); const g = smooth((b - w) * 3.2); const at = (list) => list[(w + list.length - 1) % list.length] * (1 - g) + list[w % list.length] * g; return { turn: at([0, 0.5, 0, -0.5]), head: at([0.5, -0.5, -0.5, 0.5]), tilt: at([0.15, 0, -0.15, 0]), bow: at([0, 0.12, 0, 0.12]), aLx: at([0, -1.57, -1.57, 0]), aLz: at([1.57, 0.1, 0.1, 1.57]), eL: at([-1.57, 0, -1.57, 0]), aRx: at([-1.57, 0, 0, -1.57]), aRz: at([0.1, 1.57, 1.57, 0.1]), eR: at([0, -1.57, 0, -1.57]), kL: at([0.2, 0, 0.2, 0]), kR: at([0, 0.2, 0, 0.2]), oL: 0.14, oR: 0.14 }; },
  // The floss: arms one way, hips the other.
  (b) => { const s = wave(b, 1); const f = wave(b, 2) > 0 ? 1 : -1; return { hips: -s * 0.3, x: -s * 0.11, lean: s * 0.05, aLx: 0.42 * f, aLz: 0.2 - s * 0.75, eL: -0.05, aRx: 0.42 * f, aRz: 0.2 + s * 0.75, eR: -0.05, kL: 0.22, kR: 0.22, lL: -0.1, lR: -0.1, oL: 0.22, oR: 0.22, tilt: s * 0.05 }; },
  // Both arms high, the whole stadium with it.
  (b) => { const s = wave(b, 4); return { lean: s * 0.13, x: s * 0.13, y: 0.05 * Math.abs(Math.sin(b * Math.PI)), tilt: s * 0.18, nod: -0.2, aLz: 2.75 + s * 0.35, eL: -0.15, aRz: 2.75 - s * 0.35, eR: -0.15, kL: 0.12 + 0.12 * s, kR: 0.12 - 0.12 * s, lL: -0.06, lR: -0.06, oL: 0.26, oR: 0.26 }; },
  // Twist, down and up again, and a spin to end it.
  (b) => { const at = ((b % 8) + 8) % 8; const s = wave(b, 1); const low = Math.sin((Math.min(at, 5) / 5) * Math.PI); const spin = smooth((at - 5.2) / 2); return { turn: spin * Math.PI * 2, y: -0.24 * low + 0.3 * Math.sin(Math.max(0, Math.min(1, (at - 5.2) / 1.6)) * Math.PI), hips: s * 0.5 * (1 - spin), lean: 0, bow: 0.2 * low, aLx: -0.7 - s * 0.4, aLz: 0.5 + spin * (1 - smooth((at - 7) / 1)) * 1, eL: -1.4, aRx: -0.7 + s * 0.4, aRz: 0.5 + spin * (1 - smooth((at - 7) / 1)) * 1, eR: -1.4, lL: -0.75 * low, kL: 1.35 * low, lR: -0.75 * low, kR: 1.35 * low, oL: 0.2, oR: 0.2 }; },
];
const ORDER = [0, 1, 0, 4, 2, 0, 5, 6, 3, 0, 1, 4, 5, 2, 0, 6];
const EACH = 8;
export function poseAt(beat) {
  const turn = Math.floor(beat / EACH);
  const pick = (index) => ({ ...base(), ...MOVES[ORDER[((index % ORDER.length) + ORDER.length) % ORDER.length]](beat) });
  const pose = pick(turn);
  const fresh = (beat - turn * EACH) / 1.2;
  if (fresh < 1) { const old = pick(turn - 1); const mix = smooth(fresh); if (old.turn > 4) old.turn -= Math.PI * 2; for (const name of NAMES) pose[name] = old[name] + (pose[name] - old[name]) * mix; }
  pose.sing = Math.max(0, Math.sin(beat * Math.PI * 1.5) * 0.6 + Math.sin(beat * Math.PI * 0.62) * 0.5);
  return pose;
}

// How it stands in the dark: head down, one arm out, waiting.
const waiting = () => ({ ...base(), nod: 0.5, head: -0.25, bow: 0.06, hips: 0.12, lean: 0.03, aLx: -0.15, aLz: 0.3, eL: -1.75, aRz: 2.45, eR: -0.05, oL: 0.3, oR: 0.24, kL: 0.12, kR: 0.02 });
// From waiting (0) to dancing (1).
export function posed(beat, go) {
  if (go >= 1) return poseAt(beat);
  const [from, to, mix] = [waiting(), poseAt(beat), smooth(go)];
  return Object.fromEntries(NAMES.map((name) => [name, from[name] + (to[name] - from[name]) * mix]));
}

export class Dancer {
  constructor(glow, { light, calm }) {
    this.group = new Group();
    this.calm = calm;
    // What was just hit, and how long it still feels it.
    this.hurt = { dancer: 0, duck0: 0, duck1: 0 };
    const coat = vinyl(glow);
    // Broad stripes, painted on.
    const shirt = vinyl(glow, "if (vTint.a > 0.2) color = mix(vec3(0.92, 0.9, 0.86), vec3(0.02, 0.05, 0.16), step(0.0, sin(vOwn.y * 74.0)));");
    this.materials = [coat, shirt];
    const node = (parent, x, y, z, parts, material = coat) => { const group = new Group(); group.position.set(x, y, z); if (parts) group.add(new Mesh(join(parts), material)); parent.add(group); return group; };

    const root = new Group();
    root.scale.setScalar(SIZE);
    this.root = root;
    this.group.add(root);
    this.hips = node(root, 0, 0.8, 0, [paint(ball(0.215, 0, 0, 0, [1, 0.72, 0.8]), DARK, 0.4), paint(new TorusGeometry(0.2, 0.026, 8, 30).rotateX(Math.PI / 2).scale(1, 1, 0.82).translate(0, 0.075, 0), [0.25, 0.1, 0.03], 0.5), paint(block(0.09, 0.07, 0.03, 0.012, 0, 0.075, 0.175), [0.95, 0.65, 0.12], 1.4)]);
    this.chest = node(this.hips, 0, 0.06, 0, [paint(ball(0.215, 0, 0.27, 0.012, [0.94, 1.36, 0.74], [28, 20]), WHITE, 0.4)], shirt);
    // The coat is open in front: a lathe that leaves a gap there.
    const profile = [[0.235, -0.1], [0.24, 0.05], [0.245, 0.22], [0.26, 0.38], [0.235, 0.5], [0.13, 0.575], [0.1, 0.59]].map(([x, y]) => new Vector2(x, y));
    const open = 0.62;
    this.chest.add(new Mesh(join([
      paint(new LatheGeometry(profile, 34, open, Math.PI * 2 - open * 2).scale(1.06, 1, 0.86), COAT, 0.35),
      paint(block(0.09, 0.32, 0.035, 0.015, 0, 0, 0).rotateZ(0.34).rotateY(0.5).translate(0.135, 0.42, 0.178), COAT.map((v) => v * 0.8), 0.35),
      paint(block(0.09, 0.32, 0.035, 0.015, 0, 0, 0).rotateZ(-0.34).rotateY(-0.5).translate(-0.135, 0.42, 0.178), COAT.map((v) => v * 0.8), 0.35),
      paint(new CylinderGeometry(0.075, 0.09, 0.13, 16).translate(0, 0.6, 0.01), SKIN, 0.4),
      ...[0.02, 0.17].flatMap((y) => [-0.19, 0.19].map((x) => paint(ball(0.019, x, y, 0.152, [1, 1, 0.5], [10, 8]), [0.3, 0.14, 0.05], 0.8))),
    ]), coat));
    // Its tails hang from hinges at the waist.
    this.tails = [[-0.13, 0.62], [0.13, -0.62], [0, 0]].map(([x, turn], index) => { const hinge = node(this.hips, x, 0.02, index === 2 ? -0.15 : -0.05); hinge.rotation.y = 0; const sheet = new Mesh(paint(block(index === 2 ? 0.34 : 0.27, 0.5, 0.035, 0.016, 0, -0.24, 0).rotateY(turn * 1.7).translate(index === 2 ? 0 : x * 0.75, 0, 0), COAT.map((v) => v * 0.93), 0.3), coat); hinge.add(sheet); return hinge; });

    this.head = node(this.chest, 0, 0.66, 0.01, [
      paint(ball(0.25, 0, 0.22, 0, [0.97, 1.04, 0.94], [32, 24]), SKIN, 0.5),
      paint(ball(0.05, -0.245, 0.2, 0, [0.6, 1.1, 0.9]), SKIN, 0.4), paint(ball(0.05, 0.245, 0.2, 0, [0.6, 1.1, 0.9]), SKIN, 0.4),
      paint(ball(0.036, 0, 0.185, 0.245, [1, 0.85, 1]), [0.95, 0.5, 0.36], 0.6),
      // Cheeks, brows, and the smallest sunglasses they had.
      paint(ball(0.05, -0.145, 0.13, 0.185, [1, 0.7, 0.4]), [0.98, 0.42, 0.33], 0.2), paint(ball(0.05, 0.145, 0.13, 0.185, [1, 0.7, 0.4]), [0.98, 0.42, 0.33], 0.2),
      paint(new CapsuleGeometry(0.016, 0.085, 4, 8).rotateZ(Math.PI / 2 + 0.24).translate(-0.095, 0.352, 0.218), HAIR, 0.4), paint(new CapsuleGeometry(0.016, 0.085, 4, 8).rotateZ(Math.PI / 2 - 0.24).translate(0.095, 0.352, 0.218), HAIR, 0.4),
      ...[-1, 1].flatMap((side) => [paint(new CylinderGeometry(0.07, 0.07, 0.03, 26).rotateX(Math.PI / 2).rotateY(side * 0.3).translate(side * 0.092, 0.258, 0.236), [0.01, 0.01, 0.015], 0.25), paint(new TorusGeometry(0.07, 0.011, 8, 28).rotateY(side * 0.3).translate(side * 0.092, 0.258, 0.248), [0.95, 0.7, 0.2], 1.6)]),
      paint(new CylinderGeometry(0.009, 0.009, 0.05, 8).rotateZ(Math.PI / 2).translate(0, 0.268, 0.256), [0.95, 0.7, 0.2], 1.4),
      // Hair: short at the sides, and then the quiff.
      paint(new SphereGeometry(0.262, 30, 14, 0, Math.PI * 2, 0, 1.5).rotateX(-0.42).translate(0, 0.235, -0.012), HAIR, 0.55),
      // Seven locks combed up from the forehead and back, highest on one side.
      ...Array.from({ length: 7 }, (_, index) => {
        const side = index / 3 - 1;
        const tall = 0.17 - 0.05 * Math.abs(side - 0.3);
        const lock = new TorusGeometry(tall, 0.056, 10, 18, 2.6).rotateZ(0.1).rotateY(-Math.PI / 2);
        return paint(lock.rotateZ(-side * 0.35 - 0.1).translate(side * 0.15, 0.4 - 0.06 * side * side, 0.07 - 0.04 * side * side), HAIR.map((v) => v * (index % 2 ? 1.05 : 0.82)), 0.3);
      }),
      paint(ball(0.17, 0, 0.42, 0.03, [1.15, 0.8, 1.05]), HAIR, 0.3),
    ]);
    this.mouth = node(this.head, 0, 0.09, 0.222, [paint(ball(0.07, 0, 0, 0, [1.15, 0.62, 0.35]), [0.16, 0.01, 0.02], 0.3), paint(block(0.12, 0.022, 0.014, 0.006, 0, 0.024, 0.018), [0.97, 0.96, 0.92], 0.8)]);

    const arm = (side) => {
      const shoulder = node(this.chest, side * 0.235, 0.47, 0, [paint(limb(0.074, 0.2), COAT, 0.35)]);
      const elbow = node(shoulder, 0, -0.23, 0, [paint(limb(0.066, 0.16), COAT, 0.35), paint(new CylinderGeometry(0.075, 0.078, 0.05, 18).translate(0, -0.17, 0), COAT.map((v) => v * 0.8), 0.3)]);
      const parts = [paint(ball(0.078, 0, -0.255, 0, [1, 1, 0.85]), WHITE, 0.5), paint(ball(0.03, -side * 0.055, -0.23, 0.045, [1, 1.3, 1]), WHITE, 0.5)];
      // One hand holds the microphone, the other one points.
      if (side < 0) parts.push(paint(new CylinderGeometry(0.02, 0.016, 0.2, 12).rotateX(Math.PI / 2 - 0.3).translate(0, -0.29, 0.07), DARK, 1), paint(ball(0.044, 0, -0.262, 0.19), [0.5, 0.5, 0.55], 1.6));
      else parts.push(paint(new CapsuleGeometry(0.022, 0.085, 4, 10).translate(0.012, -0.36, 0.02), WHITE, 0.5));
      elbow.add(new Mesh(join(parts), coat));
      return [shoulder, elbow];
    };
    const leg = (side) => {
      const hip = node(this.hips, side * 0.108, -0.04, 0, [paint(limb(0.088, 0.26), DARK, 0.35)]);
      const knee = node(hip, 0, -0.33, 0, [paint(limb(0.074, 0.24), DARK, 0.35), paint(new CylinderGeometry(0.06, 0.06, 0.07, 14).translate(0, -0.29, 0), WHITE, 0.3)]);
      // Shoes, far too big.
      knee.add(new Mesh(join([paint(block(0.18, 0.12, 0.34, 0.055, 0, -0.355, 0.065), RED, 0.9), paint(block(0.195, 0.05, 0.36, 0.022, 0, -0.41, 0.065), WHITE, 0.5), paint(ball(0.085, 0, -0.36, 0.19, [1.05, 0.72, 0.85]), WHITE, 0.6)]), coat));
      return [hip, knee];
    };
    this.arms = [arm(-1), arm(1)];
    this.legs = [leg(-1), leg(1)];

    this.troupe = this.buckets(glow, light);
    this.ducks = this.birds(coat);
    this.balls = this.beach(glow, light);
    this.group.add(this.troupe, ...this.ducks, this.balls);
  }

  // Six buckets of popcorn with legs, kicking in a line. The shader does the dancing.
  buckets(glow, light) {
    const tag = (geometry, part) => { const flat = geometry.index ? geometry.toNonIndexed() : geometry; flat.deleteAttribute("uv"); flat.setAttribute("part", new BufferAttribute(new Float32Array(flat.attributes.position.count).fill(part), 1)); return flat; };
    const parts = [tag(new CylinderGeometry(0.62, 0.45, 1.25, light ? 20 : 32, 1).translate(0, 1.5, 0), 0)];
    for (let i = 0; i < 17; i += 1) { const [turn, far] = [i * 2.4, Math.sqrt(i / 17) * 0.5]; parts.push(tag(ball(0.17 + 0.05 * ((i * 0.618) % 1), Math.cos(turn) * far, 2.16 + (1 - far) * 0.26, Math.sin(turn) * far, [1, 0.85, 1], [10, 7]), 1)); }
    // Eyes and a grin on the side you see.
    for (const side of [-1, 1]) parts.push(tag(ball(0.13, side * 0.2, 1.72, 0.52, [1, 1.2, 0.5], [16, 12]), 2), tag(ball(0.062, side * 0.2, 1.71, 0.595, [1, 1.2, 0.5], [12, 8]), 3));
    parts.push(tag(new TorusGeometry(0.17, 0.035, 8, 20, Math.PI).rotateZ(Math.PI).translate(0, 1.42, 0.515), 3));
    for (const side of [-1, 1]) {
      const kind = side < 0 ? 4 : 5;
      parts.push(tag(new CylinderGeometry(0.075, 0.07, 0.85, 10).translate(side * 0.2, 0.5, 0), kind), tag(block(0.24, 0.16, 0.44, 0.07, side * 0.2, 0.08, 0.09), kind + 2));
      parts.push(tag(new CapsuleGeometry(0.06, 0.5, 4, 10).rotateZ(-side * 2.3).translate(side * 0.86, 1.95, 0), kind + 4), tag(ball(0.13, side * 1.08, 2.18, 0, [1, 1, 1], [14, 10]), kind + 4));
    }
    const merged = join(parts);
    const geometry = new InstancedBufferGeometry();
    for (const name of ["position", "normal", "part"]) geometry.setAttribute(name, merged.attributes[name]);
    const spots = [-29, -21, -13, 13, 21, 29].flatMap((x, index) => [x, DECK, EDGE - 3.5 - (index % 2) * 1.2, index]);
    geometry.setAttribute("place", new InstancedBufferAttribute(new Float32Array(spots), 4));
    geometry.instanceCount = 6;
    const mesh = new Mesh(geometry, shade(glow, {
      vertex: `attribute float part; attribute vec4 place; varying vec3 vAt; varying vec3 vFace; varying vec3 vOwn; varying float vPart;
        mat3 turnX(float a) { float c = cos(a); float s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
        mat3 turnZ(float a) { float c = cos(a); float s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
        void main() {
          float move = (1.0 - 0.8 * uStill) * party(place.xyz); float beat = uBeat; vPart = part; vOwn = position;
          float flip = mod(place.w, 2.0) < 0.5 ? 1.0 : -1.0;
          float hop = abs(sin(beat * 3.1416)) * move; float sway = sin(beat * 1.5708 * 2.0) * move;
          vec3 at = position; vec3 n = normal;
          if (part > 3.5 && part < 7.5) {
            // Legs kick by turns.
            float side = (part < 4.5 || (part > 5.5 && part < 6.5)) ? 1.0 : -1.0;
            float kick = max(0.0, sin(beat * 3.1416) * side * flip) * 1.25 * move;
            vec3 hip = vec3(position.x, 0.95, 0.0); at = hip + turnX(-kick) * (at - hip); n = turnX(-kick) * n;
          } else if (part > 7.5) {
            float side = part < 8.5 ? -1.0 : 1.0; vec3 joint = vec3(side * 0.62, 1.75, 0.0); float up = (0.35 + 0.5 * sin(beat * 3.1416 + place.w)) * side * move;
            at = joint + turnZ(up) * (at - joint); n = turnZ(up) * n;
          } else if (part > 0.5 && part < 1.5) at.y += 0.16 * hop * hash(floor(position.x * 5.0) + floor(position.z * 5.0) * 7.0);
          float squash = 1.0 - 0.07 * (1.0 - hop) * move; at.y *= squash;
          at = turnZ(sway * 0.12 * flip) * at; n = turnZ(sway * 0.12 * flip) * n;
          at.y += hop * 0.22;
          vec3 world = place.xyz + at * 2.55; vAt = world; vFace = n;
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        }`,
      fragment: `${TOY} varying vec3 vAt; varying vec3 vFace; varying vec3 vOwn; varying float vPart;
        void main() {
          vec3 color = vPart < 0.5 ? mix(vec3(0.8, 0.03, 0.05), vec3(0.93, 0.9, 0.85), step(0.0, sin(atan(vOwn.x, vOwn.z) * 11.0)))
            : vPart < 1.5 ? vec3(0.98, 0.82, 0.42) : vPart < 2.5 ? vec3(0.95) : vPart < 3.5 ? vec3(0.02) : vPart < 5.5 ? vec3(0.05) : vPart < 7.5 ? vec3(0.95, 0.75, 0.1) : vec3(0.93, 0.9, 0.86);
          gl_FragColor = vec4(finish(toy(color, normalize(vFace), vAt, vPart < 0.5 || vPart > 5.5 ? 0.5 : 0.15)), 1.0);
        }`,
    }));
    mesh.frustumCulled = false;
    return mesh;
  }

  // Two rubber ducks, nine metres high. They nod.
  birds(material) {
    const yellow = [0.98, 0.72, 0.04];
    const parts = () => [
      paint(ball(1, 0, 0.8, -0.1, [1, 0.78, 1.25], [28, 20]), yellow, 0.8), paint(new ConeGeometry(0.42, 0.9, 18).rotateX(-1.05).translate(0, 1.15, -1.3), yellow, 0.7),
      paint(ball(0.66, 0, 1.98, 0.48, [1, 0.98, 1], [28, 20]), yellow, 0.8),
      paint(ball(0.3, 0, 1.82, 1.12, [1.15, 0.38, 1]), [0.98, 0.33, 0.03], 0.8),
      ...[-1, 1].flatMap((side) => [paint(ball(0.62, side * 0.82, 0.92, -0.2, [0.32, 0.62, 1.05]), [0.95, 0.64, 0.03], 0.6), paint(block(0.46, 0.32, 0.1, 0.045, side * 0.27, 2.18, 1.06), [0.01, 0.01, 0.014], 0.3)]),
      paint(block(1.1, 0.07, 0.08, 0.02, 0, 2.31, 1.05), [0.01, 0.01, 0.014], 0.3),
    ];
    return DUCKS.map(({ x, z }) => { const side = Math.sign(x); const duck = new Mesh(join(parts()), material); duck.position.set(x, DECK, z); duck.rotation.y = -side * 0.35; duck.scale.setScalar(3.5); return duck; });
  }

  // Beach balls, thrown from hand to hand.
  beach(glow, light) {
    const mesh = new InstancedMesh(new SphereGeometry(1.15, 20, 14), shade(glow, {
      vertex: "varying vec3 vOwn; varying vec3 vFace; varying vec3 vAt; void main() { vOwn = position; vec4 world = instanceMatrix * vec4(position, 1.0); vFace = mat3(instanceMatrix) * normal; vAt = world.xyz; gl_Position = projectionMatrix * viewMatrix * world; }",
      fragment: `${TOY} varying vec3 vOwn; varying vec3 vFace; varying vec3 vAt; void main() { float k = floor((atan(vOwn.x, vOwn.z) / 6.2832 + 0.5) * 6.0); vec3 color = mod(k, 2.0) < 0.5 ? vec3(0.95) : k < 2.0 ? vec3(0.9, 0.05, 0.1) : k < 4.0 ? vec3(0.05, 0.35, 0.95) : vec3(0.98, 0.75, 0.05); if (abs(vOwn.y) > 1.08) color = vec3(0.95); gl_FragColor = vec4(finish(toy(color, normalize(vFace), vAt, 0.6) * 0.8), 1.0); }`,
    }), light ? 3 : 6);
    mesh.frustumCulled = false;
    this.matrix = new Matrix4();
    this.axis = new Vector3(0.6, 0.64, 0.48);
    return mesh;
  }

  hit(what) { this.hurt[what] = 1; }

  // "go" is how far the star has woken up, "on" the same for everybody else on stage.
  step(beat, time, delta = 0, go = 1, on = 1) {
    const { hurt } = this;
    for (const name of Object.keys(hurt)) hurt[name] = Math.max(0, hurt[name] - delta / 1.3);
    const pose = posed(this.calm ? beat * 0.5 : beat, go);
    const mild = this.calm ? 0.45 : 1;
    const { root, hips, chest, head, mouth, tails, arms, legs } = this;
    root.position.set(DANCER.x + pose.x * SIZE, DANCER.y + 0.1 + pose.y * SIZE, DANCER.z);
    const ouch = hurt.dancer * hurt.dancer;
    root.rotation.set(-0.3 * ouch, this.calm ? 0 : pose.turn, Math.sin(time * 21) * 0.2 * ouch);
    root.scale.set(SIZE * (1 + 0.1 * ouch), SIZE * (1 - 0.16 * ouch * Math.abs(Math.cos(time * 15))), SIZE * (1 + 0.1 * ouch));
    hips.rotation.set(0, pose.hips * mild, 0);
    chest.rotation.set(pose.bow * mild, -pose.hips * 1.35 * mild, pose.lean * mild);
    head.rotation.set(pose.nod * mild - 0.5 * ouch, pose.head * mild, pose.tilt * mild);
    mouth.scale.set(1 - pose.sing * 0.2, 0.35 + Math.max(pose.sing * go, ouch * 1.2) * 1.15, 1);
    [["aL", "eL", -1], ["aR", "eR", 1]].forEach(([name, elbow, side], index) => {
      arms[index][0].rotation.set(pose[`${name}x`] * mild, 0, side * (0.08 + pose[`${name}z`] * mild));
      arms[index][1].rotation.set(pose[elbow] * mild, 0, 0);
    });
    [["lL", "kL", "oL", -1], ["lR", "kR", "oR", 1]].forEach(([name, knee, out, side], index) => {
      legs[index][0].rotation.set(pose[name] * mild, 0, side * pose[out] * mild);
      legs[index][1].rotation.set(pose[knee] * mild, 0, -side * pose[out] * 0.7 * mild);
    });
    const flap = this.calm ? 0.05 : 0.5 + 0.5 * Math.sin(beat * Math.PI * 2);
    tails.forEach((tail, index) => { tail.rotation.set((index === 2 ? 0.16 : 0.08) + 0.28 * flap, 0, (index === 0 ? -1 : index === 1 ? 1 : 0) * (0.1 + 0.18 * flap) - pose.lean * 0.7); });
    this.ducks.forEach((duck, index) => { const nod = this.calm ? 0 : on * Math.abs(Math.sin(beat * Math.PI * 0.5 + index * 1.57)); const jump = hurt[`duck${index}`]; duck.position.y = DECK + nod * 0.8 + 9 * jump * (1 - jump) * 1.6; duck.rotation.set(0, (index ? -0.35 : 0.35) + Math.PI * 2 * jump * jump, on * (this.calm ? 0.02 : 0.1) * Math.sin(beat * Math.PI * 0.5 + index)); });
    for (let i = 0; i < this.balls.count; i += 1) {
      // Up from one spot, down on the next.
      const own = time / (2.6 + i * 0.23) + i * 0.37;
      const [from, part] = [Math.floor(own), own % 1];
      const at = (n) => [Math.sin(n * 2.4 + i * 1.9) * 33, Math.cos(n * 1.7 + i * 2.3) * 22 - 74];
      const [a, b] = [at(from), at(from + 1)];
      this.matrix.makeRotationAxis(this.axis, time * (1 + i * 0.2)).setPosition(a[0] + (b[0] - a[0]) * part, FIELD + 3.4 + 4 * (6 + i) * part * (1 - part) * 0.75, a[1] + (b[1] - a[1]) * part);
      this.balls.setMatrixAt(i, this.matrix);
    }
    this.balls.instanceMatrix.needsUpdate = true;
  }
}

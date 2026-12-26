import { BoxGeometry, BufferAttribute, ConeGeometry, CylinderGeometry, DynamicDrawUsage, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, Matrix4, ShaderMaterial, SphereGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { faceAtlas, lookOf } from "@/pages/movie/theatre/faces";
import { floorAt, hallDepth, seatPosition, stageOf } from "@/pages/movie/theatre/rooms";
import { FINISH } from "@/pages/movie/theatre/surfaces";

/*
  The friends who watch with you: a round head with a silly face, a shirt, and a
  bucket of popcorn they keep eating from. All of them are one drawing. Every
  corner knows which part of the body it belongs to, and the shader moves the
  parts: the head turns where its owner really looks, a hand travels from the
  bucket to the mouth, and whoever talks bounces, the top of their head flapping
  open at the mouth like a puppet's. Somebody who gets up and flies around the
  hall is drawn where they really are. Popcorn can be thrown, and it lands.
*/
export const MOST = 120;
const HEAD = [0, 1.17, 0.02];
const R = 0.15;
// Where the head comes apart to talk, as a share of its radius: between two rings of the ball.
const SPLIT = -0.35;
const PART = { shirt: 0, face: 1, neck: 2, hand: 3, hold: 4, bucket: 5, corn: 6, kernel: 7, ear: 8, legs: 9, shoes: 10, hat: 20 };

const tagged = (geometry, part) => {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  flat.deleteAttribute("uv");
  flat.setAttribute("part", new BufferAttribute(new Float32Array(flat.attributes.position.count).fill(part), 1));
  return flat;
};
const ball = (radius, x, y, z, scale = [1, 1, 1], cuts = [14, 10]) => new SphereGeometry(radius, ...cuts).scale(...scale).translate(x, y, z);
const onHead = (geometry) => geometry.translate(...HEAD);
// The top of a ball, down to "low" radians from the crown, tipped back a little.
const cap = (radius, low, tip) => new SphereGeometry(radius, 24, 10, 0, Math.PI * 2, 0, low).rotateX(tip);

function body() {
  const parts = [];
  const add = (part, ...shapes) => shapes.forEach((shape) => parts.push(tagged(shape, part)));
  add(PART.shirt, ball(0.2, 0, 0.7, 0.06, [1, 1.35, 0.62], [18, 12]), ball(0.2, 0, 0.9, 0.06, [1.15, 0.42, 0.58]), ball(0.075, -0.22, 0.86, 0.04), ball(0.075, 0.22, 0.86, 0.04));
  add(PART.neck, new CylinderGeometry(0.05, 0.06, 0.12, 12).translate(0, 1.01, 0.04));
  add(PART.face, onHead(new SphereGeometry(R, 30, 22)));
  add(PART.ear, onHead(ball(0.036, -R, 0, 0, [0.6, 1, 0.8], [8, 6])), onHead(ball(0.036, R, 0, 0, [0.6, 1, 0.8], [8, 6])));
  for (const side of [-1, 1]) {
    add(PART.legs, new CylinderGeometry(0.07, 0.064, 0.38, 10).rotateX(Math.PI / 2).translate(side * 0.09, 0.52, -0.16), new CylinderGeometry(0.056, 0.05, 0.44, 10).translate(side * 0.09, 0.3, -0.36));
    add(PART.shoes, new BoxGeometry(0.1, 0.075, 0.22).translate(side * 0.09, 0.045, -0.42));
  }
  // The bucket sits on the lap, heaped.
  add(PART.bucket, new CylinderGeometry(0.1, 0.07, 0.2, 24).translate(0, 0.7, -0.2));
  const heap = [[0, 0.82, 0, 0.05], [0.05, 0.81, 0.02, 0.04], [-0.05, 0.81, 0.01, 0.042], [0.01, 0.81, -0.055, 0.04], [-0.02, 0.815, 0.055, 0.038], [0.04, 0.845, -0.02, 0.034], [-0.035, 0.85, -0.015, 0.036], [0.005, 0.87, 0.015, 0.034]];
  add(PART.corn, ...heap.map(([x, y, z, size]) => ball(size, x, y, z - 0.2, [1, 0.86, 1], [8, 6])));
  add(PART.hold, ball(0.05, -0.125, 0.71, -0.2, [0.8, 1, 1], [10, 8]));
  // The hand that eats, and what it carries, start at nothing: the shader puts them where they are.
  add(PART.hand, ball(0.05, 0, 0, 0, [1, 0.9, 1], [10, 8]));
  add(PART.kernel, ball(0.03, 0, 0.055, -0.012, [1, 0.86, 1], [8, 6]));

  const hat = (index, ...shapes) => add(PART.hat + index, ...shapes.map(onHead));
  hat(1, cap(R * 1.045, 1.72, 0.52));
  hat(2, ball(0.2, 0, 0.085, 0.07, [1, 0.96, 1], [20, 14]));
  hat(3, cap(R * 1.08, 1.42, 0.3), ball(0.048, 0, R * 1.14, 0.045));
  hat(4, new ConeGeometry(0.085, 0.27, 20).translate(0, R * 0.9 + 0.135, 0).rotateZ(-0.2), ball(0.03, 0, R * 0.9 + 0.28, 0).rotateZ(-0.2));
  hat(5, cap(R * 1.07, 1.38, 0.24), new CylinderGeometry(0.115, 0.115, 0.014, 20, 1, false, Math.PI / 2, Math.PI).translate(0, 0.065, -0.115));
  hat(6, new CylinderGeometry(0.108, 0.1, 0.21, 24).translate(0, R * 0.8 + 0.105, 0.01), new CylinderGeometry(0.175, 0.175, 0.016, 28).translate(0, R * 0.8, 0.01));
  hat(7, ...Array.from({ length: 6 }, (_, index) => { const lean = -0.85 + index * 0.4; return new ConeGeometry(0.032, 0.13, 8).translate(0, R + 0.045, 0).rotateX(lean); }));
  hat(8, cap(R * 1.045, 1.6, 0.45), ball(0.068, -0.125, 0.125, 0.02), ball(0.068, 0.125, 0.125, 0.02));
  const merged = mergeGeometries(parts);
  parts.forEach((part) => part.dispose());
  return merged;
}

const VERTEX = /* glsl */ `
  attribute float part;
  attribute vec4 who;   // face, hat, a number of their own, how much of them is here
  attribute vec4 head;  // turned, raised, talking, 1 for yourself
  attribute vec3 skin;
  attribute vec3 shirt;
  attribute vec3 hair;
  attribute vec2 spot;  // row, seat
  uniform float uTime;
  uniform float uStill;
  uniform vec4 uMine;
  varying vec3 vAt;
  varying vec3 vFace;
  varying vec3 vRel;
  varying vec3 vLocal;
  varying float vPart;
  varying float vKind;
  varying float vOpen;
  varying vec3 vSkin;
  varying vec3 vShirt;
  varying vec3 vHair;
  const vec3 H = vec3(${HEAD.map((value) => value.toFixed(3)).join(", ")});
  mat3 turnY(float a) { float c = cos(a); float s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
  mat3 turnX(float a) { float c = cos(a); float s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
  void main() {
    float own = who.z;
    float lively = 1.0 - uStill;
    float talk = head.z;
    // One handful: up to the mouth, a moment there, back down, then chewing.
    float t = fract(uTime / (4.0 + 3.0 * fract(own * 7.31)) + own * 3.7);
    float up = smoothstep(0.0, 0.13, t) * (1.0 - smoothstep(0.2, 0.33, t)) * lively;
    float chew = smoothstep(0.14, 0.2, t) * (1.0 - smoothstep(0.5, 0.64, t)) * lively;
    float sway = 0.05 * sin(uTime * 0.37 + own * 31.0) * lively;
    mat3 nod = turnY(head.x + sway) * turnX(head.y + 0.035 * chew * sin(uTime * 16.0 + own * 40.0) + 0.08 * talk * sin(uTime * 12.0 + own * 9.0));
    vec3 at = position;
    vec3 face = normal;
    vRel = vec3(0.0);
    vOpen = 0.0;
    bool hat = part > 19.5;
    if (hat || (part > 0.5 && part < 1.5) || (part > 7.5 && part < 8.5)) {
      vec3 rel = position - H;
      if (hat && abs(part - 20.0 - who.y) > 0.5) rel = vec3(0.0);
      vRel = rel / ${R.toFixed(3)};
      // The mouth: everything above it swings up on a hinge at the back of the head.
      float flap = talk * (0.16 + 0.5 * abs(sin(uTime * 10.0 + own * 9.0)));
      vOpen = flap;
      vec3 hinge = vec3(0.0, ${(SPLIT * R).toFixed(4)}, ${(0.8 * R).toFixed(4)});
      if (rel.y > hinge.y && (!hat || abs(part - 20.0 - who.y) < 0.5)) { rel = hinge + turnX(flap) * (rel - hinge); face = turnX(flap) * face; }
      at = H + nod * rel;
      face = nod * face;
    }
    if ((part > 2.5 && part < 3.5) || (part > 6.5 && part < 7.5)) {
      vec3 mouth = H + nod * vec3(0.0, -0.075, -0.165);
      vec3 hand = mix(vec3(0.115, 0.89, -0.2), mouth + vec3(0.03, -0.035, -0.03), up) + vec3(0.07, 0.0, -0.05) * sin(3.1416 * up);
      float carried = part > 6.5 ? step(0.03, up) * step(t, 0.17) : 1.0;
      at = hand + position * carried;
    }
    // Breathing, and a bounce for whoever is talking.
    if (part < 2.5 || part > 7.5) at.y += (0.005 * sin(uTime * 1.6 + own * 20.0) * lively + 0.022 * talk * abs(sin(uTime * 9.0 + own * 9.0))) * smoothstep(0.5, 0.9, position.y);

    float here = who.w;
    vec3 crown = (modelMatrix * instanceMatrix * vec4(H, 1.0)).xyz;
    // Your own head would sit right in front of your eyes.
    if (head.w > 0.5) here *= smoothstep(0.55, 1.15, distance(cameraPosition, crown));
    float ahead = max(step(spot.x + 0.5, uMine.x) * min(uMine.z, 1.0), uMine.z - 1.0);
    here *= 1.0 - ahead;
    at = vec3(0.0, 0.5, 0.0) + (at - vec3(0.0, 0.5, 0.0)) * here;

    vLocal = position;
    vPart = part;
    vKind = who.x;
    vSkin = skin; vShirt = shirt; vHair = hair;
    vec4 world = modelMatrix * instanceMatrix * vec4(at, 1.0);
    vFace = mat3(modelMatrix) * mat3(instanceMatrix) * face;
    vAt = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const FRAGMENT = /* glsl */ `
  ${FINISH}
  uniform vec3 uZone[6];
  uniform float uGlow;
  uniform float uHouse;
  uniform vec3 uLampColor;
  uniform vec3 uScreen;
  uniform sampler2D uFaces;
  varying vec3 vAt;
  varying vec3 vFace;
  varying vec3 vRel;
  varying vec3 vLocal;
  varying float vPart;
  varying float vKind;
  varying float vOpen;
  varying vec3 vSkin;
  varying vec3 vShirt;
  varying vec3 vHair;
  void main() {
    vec3 n = normalize(vFace);
    vec3 eye = normalize(cameraPosition - vAt);
    vec3 tone = vShirt;
    float shine = 0.0;
    // Read for every part, or the picture gets a seam where the face ends.
    float kind = floor(vKind + 0.5);
    vec3 d = normalize(vRel + vec3(0.0, 0.0, -0.0001));
    vec2 uv = clamp(vec2(-d.x, -d.y) * 0.56 + 0.5, 0.02, 0.98);
    vec2 cell = (vec2(mod(kind, 4.0), floor(kind / 4.0)) + uv) / 4.0;
    vec4 face = texture2D(uFaces, vec2(cell.x, 1.0 - cell.y));
    if (vPart > 19.5) {
      tone = vHair;
      // The party hat has stripes.
      if (abs(vPart - 24.0) < 0.5) tone = mix(vHair + 0.05, vec3(0.9, 0.78, 0.1), step(0.0, sin(vRel.y * 30.0 + vRel.x * 9.0)));
    } else if (vPart > 9.5) tone = vec3(0.012);
    else if (vPart > 8.5) tone = vec3(0.022, 0.026, 0.05) + vShirt.bgr * 0.04;
    else if (vPart > 7.5) tone = vSkin * 0.92;
    else if (vPart > 5.5) tone = vec3(0.92, 0.8, 0.5) * (0.86 + 0.16 * hash(floor(vLocal.xz * 260.0) + floor(vLocal.y * 260.0)));
    else if (vPart > 4.5) {
      float around = atan(vLocal.x, vLocal.z + 0.2);
      tone = mix(vec3(0.6, 0.012, 0.02), vec3(0.86, 0.84, 0.8), step(0.0, sin(around * 8.0)));
      shine = 0.25;
    } else if (vPart > 1.5) tone = vSkin * (vPart < 2.5 ? 0.85 : 1.0);
    else if (vPart > 0.5) {
      // The face is wrapped round the front of the head, so it shows from the side too.
      tone = vSkin;
      tone = mix(tone, face.rgb * face.rgb, face.a * smoothstep(0.0, 0.15, -d.z) * (1.0 - smoothstep(0.44, 0.49, length(uv - 0.5))));
      // Inside the open mouth: teeth above, a tongue below.
      float gap = smoothstep(0.03, 0.12, vOpen) * step(${(SPLIT - 0.055).toFixed(3)}, vRel.y) * step(vRel.y, ${(SPLIT + 0.06).toFixed(3)}) * smoothstep(0.05, 0.3, -d.z);
      vec3 inside = vec3(0.13, 0.008, 0.016);
      inside = mix(inside, vec3(0.86, 0.85, 0.8), step(${(SPLIT + 0.03).toFixed(3)}, vRel.y) * step(0.14, fract(vRel.x * 5.0 + 0.5)) * step(abs(vRel.x), 0.6));
      inside = mix(inside, vec3(0.6, 0.13, 0.17), 1.0 - smoothstep(0.12, 0.26, length(vec2(vRel.x, (vRel.y - ${(SPLIT - 0.06).toFixed(3)}) * 2.4))));
      tone = mix(tone, inside, gap);
    }
    vec3 all = vec3(0.0);
    for (int i = 0; i < 6; i++) all += uZone[i];
    vec3 to = vec3(0.0, uScreen.z, 0.0) - vAt;
    float far = dot(to, to);
    float area = uScreen.x * uScreen.y;
    float facing = max(dot(n, eye), 0.0);
    vec3 screen = all / 6.0 * (0.28 + 0.72 * max(dot(n, to * inversesqrt(far)), 0.0)) * area / (3.1416 * far + area * 0.3) * 1.5 * uGlow;
    vec3 house = uLampColor * uHouse * (0.26 + 0.5 * max(n.y, 0.0) + 0.24 * facing) * 0.42;
    float rim = pow(1.0 - facing, 2.6);
    // Never quite dark: you came to see each other.
    vec3 lit = screen + house + 0.035 + rim * (0.04 + 0.6 * (screen + house));
    float low = 0.5 + 0.5 * smoothstep(0.3, 0.95, vLocal.y);
    gl_FragColor = vec4(finish(tone * lit * low + shine * rim * (screen + house)), 1.0);
  }
`;

export class Friends {
  constructor(shared, { calm = false, fine = true } = {}) {
    const geometry = body();
    const slot = (name, size) => { const data = new InstancedBufferAttribute(new Float32Array(MOST * size), size).setUsage(DynamicDrawUsage); geometry.setAttribute(name, data); return data; };
    this.data = { who: slot("who", 4), head: slot("head", 4), skin: slot("skin", 3), shirt: slot("shirt", 3), hair: slot("hair", 3), spot: slot("spot", 2) };
    this.faces = faceAtlas(fine ? 1024 : 512);
    const shares = Object.fromEntries(["uZone", "uGlow", "uHouse", "uLampColor", "uScreen", "uPresence", "uTime", "uMine"].map((name) => [name, shared[name]]));
    this.material = new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...shares, uFaces: { value: this.faces }, uStill: { value: calm ? 1 : 0 } } });
    this.mesh = new InstancedMesh(geometry, this.material, MOST);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.calm = calm;
    this.list = [];
  }

  // Everybody in this hall. People who left shrink away first.
  set(room, people) {
    const wanted = new Map(people.slice(0, MOST).map((person) => [person.id, person]));
    for (const friend of this.list) if (!wanted.has(friend.id)) friend.goal = 0;
    for (const person of wanted.values()) {
      let friend = this.list.find((known) => known.id === person.id);
      if (!friend) {
        if (this.list.length >= MOST) continue;
        friend = { id: person.id, shown: this.calm ? 1 : 0, speed: 0, yaw: 0, pitch: 0, turn: 0, lift: 0, talk: 0, loud: 0, hit: 0, air: null, own: (person.look % 997) / 997, matrix: new Matrix4() };
        this.list.push(friend);
      }
      const moved = friend.row !== person.row || friend.seat !== person.seat || friend.hall !== room.id;
      if (moved && friend.pos && !friend.air && !this.calm) friend.shown = Math.min(friend.shown, 0.35);
      const home = seatPosition(room, person);
      // A new seat is taken at once. Out of the air you float down to it.
      if (!friend.pos || (moved && !friend.air)) { friend.pos = { x: home.x, y: home.y, z: home.z }; friend.spin = home.turn; }
      Object.assign(friend, { row: person.row, seat: person.seat, hall: room.id, me: Boolean(person.me), goal: 1, style: lookOf(person.look), home });
      this.settle(friend, 0);
    }
    this.dirty = true;
  }
  find(id) { return this.list.find((known) => known.id === id); }
  turn(id, yaw, pitch) { const friend = this.find(id); if (friend) { friend.turn = Math.max(-3.2, Math.min(3.2, yaw)); friend.lift = Math.max(-1.2, Math.min(1.2, pitch)); this.dirty = true; } }
  // Up and about: "at" is where their eyes are, or nothing once they sit again.
  fly(id, at) { const friend = this.find(id); if (friend && (at || friend.air)) { friend.air = at ? { x: at.x, y: at.y, z: at.z } : null; this.dirty = true; } }
  // You yourself are exactly where the camera is.
  carry(at, yaw) {
    const friend = this.list.find((known) => known.me);
    if (!friend || (!at && !friend.air)) return;
    friend.air = at ? { x: at.x, y: at.y, z: at.z } : null;
    if (at) { friend.turn = yaw; friend.pos = { x: at.x, y: at.y - HEAD[1], z: at.z }; friend.spin = yaw; }
    this.dirty = true;
  }
  bonk(id) { const friend = this.find(id); if (friend) { friend.hit = 1; this.dirty = true; } }
  // Heads, for whatever flies through the hall.
  heads() { return this.list.filter((friend) => friend.shown > 0.5 && friend.at).map((friend) => ({ id: friend.id, me: friend.me, ...friend.at })); }
  each(visit) { for (const friend of this.list) if (friend.pos) visit(friend.id, friend.pos); }
  settle(friend, bob) {
    const { x, y, z } = friend.pos;
    friend.matrix.makeRotationY(friend.spin).setPosition(x, y + bob, z);
    friend.at = { x, y: y + bob + HEAD[1], z };
  }
  speak(id, level) { const friend = this.find(id); if (friend && Math.abs(friend.loud - level) > 0.02) { friend.loud = level; this.dirty = true; } }
  get shown() { return this.list.length > 0; }
  where(id) { return this.find(id)?.at || null; }

  // One step of everything that moves by itself. True while something still does.
  step(delta) {
    if (!this.dirty && !this.moving) return false;
    let moving = false;
    this.clock = (this.clock || 0) + delta;
    const near = (friend, name, goal, rate) => { const gap = goal - friend[name]; if (Math.abs(gap) < 0.002) { friend[name] = goal; return; } friend[name] += gap * (1 - Math.exp(-delta * rate)); moving = true; };
    for (const friend of this.list) {
      // A soft spring that overshoots a little, so people pop into their seat.
      const pull = (friend.goal - friend.shown) * 150 - friend.speed * 13;
      friend.speed += pull * delta;
      friend.shown += friend.speed * delta;
      if (Math.abs(friend.goal - friend.shown) < 0.002 && Math.abs(friend.speed) < 0.02) { friend.shown = friend.goal; friend.speed = 0; } else moving = true;
      // In the air the whole body turns where they look, in a seat only the head.
      near(friend, "yaw", friend.air ? 0 : Math.max(-2.5, Math.min(2.5, friend.turn)), 9); near(friend, "pitch", friend.lift, 9); near(friend, "talk", friend.loud, 14);
      if (friend.hit > 0.02) { friend.hit *= Math.exp(-delta * 3.2); moving = true; } else friend.hit = 0;
      const goal = friend.air ? { x: friend.air.x, y: friend.air.y - HEAD[1], z: friend.air.z } : friend.home;
      const ease = 1 - Math.exp(-delta * 9);
      for (const axis of ["x", "y", "z"]) {
        const gap = goal[axis] - friend.pos[axis];
        if (Math.abs(gap) < 0.004) friend.pos[axis] = goal[axis]; else { friend.pos[axis] += gap * ease; moving = true; }
      }
      const round = (friend.air ? friend.turn : friend.home.turn) - friend.spin;
      const turn = Math.atan2(Math.sin(round), Math.cos(round));
      if (Math.abs(turn) < 0.01) friend.spin += turn; else { friend.spin += turn * ease; moving = true; }
      if (friend.air && !friend.me) moving = true;
      this.settle(friend, friend.air && !this.calm ? 0.05 * Math.sin(this.clock * 2.3 + friend.own * 20) : 0);
    }
    this.list = this.list.filter((friend) => friend.goal > 0 || friend.shown > 0.02);
    this.write();
    this.dirty = false;
    this.moving = moving;
    return moving;
  }

  write() {
    const { who, head, skin, shirt, hair, spot } = this.data;
    this.list.forEach((friend, index) => {
      const { style } = friend;
      this.mesh.setMatrixAt(index, friend.matrix);
      who.setXYZW(index, style.face, style.hat, friend.own, Math.max(0, friend.shown));
      // Popcorn to the head: it rocks for a moment.
      const rock = friend.hit ? friend.hit * Math.sin(this.clock * 24) : 0;
      head.setXYZW(index, friend.yaw + rock * 0.3, friend.pitch - Math.abs(rock) * 0.45, friend.talk, friend.me ? 1 : 0);
      skin.setXYZ(index, ...style.skin); shirt.setXYZ(index, ...style.shirt); hair.setXYZ(index, ...style.hair);
      spot.setXY(index, friend.row, friend.seat);
    });
    this.mesh.count = this.list.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    Object.values(this.data).forEach((data) => { data.needsUpdate = true; });
  }

  dispose() { this.faces.dispose(); }
}

/*
  Popcorn in the air. Each throw is a handful that always spreads the same way,
  so everybody in the hall sees it fly, bounce and land alike.
*/
const SPREAD = [[0, 0, 12.5], [0.04, 0.025, 11.6], [-0.035, 0.03, 13.1], [0.025, -0.04, 11.1], [-0.045, -0.02, 12.2]];
const KERNELS = 90;
const CORN = /* glsl */ `
  ${FINISH}
  uniform vec3 uZone[6];
  uniform float uGlow;
  uniform float uHouse;
  uniform vec3 uLampColor;
  uniform vec3 uScreen;
  varying vec3 vAt;
  varying vec3 vFace;
  void main() {
    vec3 n = normalize(vFace);
    vec3 all = vec3(0.0);
    for (int i = 0; i < 6; i++) all += uZone[i];
    vec3 to = vec3(0.0, uScreen.z, 0.0) - vAt;
    float far = dot(to, to);
    float area = uScreen.x * uScreen.y;
    vec3 screen = all / 6.0 * (0.35 + 0.65 * max(dot(n, to * inversesqrt(far)), 0.0)) * area / (3.1416 * far + area * 0.3) * 1.5 * uGlow;
    vec3 lit = screen + uLampColor * uHouse * (0.5 + 0.3 * n.y) * 0.42 + 0.07;
    gl_FragColor = vec4(finish(vec3(0.95, 0.85, 0.58) * lit), 1.0);
  }
`;
export class Corn {
  constructor(shared) {
    const shares = Object.fromEntries(["uZone", "uGlow", "uHouse", "uLampColor", "uScreen", "uPresence", "uTime"].map((name) => [name, shared[name]]));
    this.material = new ShaderMaterial({
      vertexShader: "varying vec3 vAt; varying vec3 vFace; void main() { vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0); vAt = world.xyz; vFace = mat3(instanceMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * world; }",
      fragmentShader: CORN, uniforms: shares,
    });
    this.mesh = new InstancedMesh(new IcosahedronGeometry(0.034, 1).scale(1, 0.82, 1.15), this.material, KERNELS);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.list = [];
    this.spot = new Matrix4();
  }
  // From where, which way (as the camera turns: left and up are positive), and whose hand.
  toss(from, yaw, pitch, by) {
    for (const [side, up, speed] of SPREAD) {
      const [turn, rise] = [yaw + side, Math.min(1.4, pitch + up + 0.1)];
      this.list.push({ x: from.x, y: from.y, z: from.z, vx: -Math.sin(turn) * Math.cos(rise) * speed, vy: Math.sin(rise) * speed, vz: -Math.cos(turn) * Math.cos(rise) * speed, by, age: 0, still: false, hit: new Set(), spin: side * 40 });
    }
    if (this.list.length > KERNELS) this.list.splice(0, this.list.length - KERNELS);
  }
  // Seats count as ground: popcorn ends up in laps.
  ground(room, x, z) {
    const row = (z + room.seats.curve * x * x - room.seats.first) / room.seats.rowPitch;
    if (row < -0.7) return z < 4.4 ? stageOf(room) : 0;
    return floorAt(room, Math.min(room.seats.rows - 1, Math.round(row))) + 0.5;
  }
  step(delta, room, heads, onHit) {
    if (!this.list.length) { this.mesh.count = 0; return false; }
    const targets = this.list.some((kernel) => !kernel.still) ? heads() : [];
    const [half, deep] = [room.room.width / 2 - 0.2, hallDepth(room) - 0.2];
    let moving = false;
    for (const kernel of this.list) {
      kernel.age += delta;
      if (kernel.still) continue;
      moving = true;
      const drag = Math.exp(-delta * 0.9);
      kernel.vy -= 9.8 * delta;
      kernel.vx *= drag; kernel.vz *= drag;
      kernel.x += kernel.vx * delta; kernel.y += kernel.vy * delta; kernel.z += kernel.vz * delta;
      kernel.spin += delta * 11;
      if (Math.abs(kernel.x) > half) { kernel.x = Math.sign(kernel.x) * half; kernel.vx *= -0.3; }
      if (kernel.z < 0.15) { kernel.z = 0.15; kernel.vz *= -0.3; } else if (kernel.z > deep) { kernel.z = deep; kernel.vz *= -0.3; }
      for (const head of targets) {
        if (kernel.hit.has(head.id) || (head.id === kernel.by && kernel.age < 0.4)) continue;
        const [dx, dy, dz] = [kernel.x - head.x, kernel.y - head.y, kernel.z - head.z];
        const far = Math.hypot(dx, dy, dz);
        if (far > 0.21) continue;
        kernel.hit.add(head.id);
        const into = (kernel.vx * dx + kernel.vy * dy + kernel.vz * dz) / (far || 1);
        if (into < 0) { kernel.vx -= (1.5 * into * dx) / far; kernel.vy -= (1.5 * into * dy) / far; kernel.vz -= (1.5 * into * dz) / far; }
        kernel.vx *= 0.5; kernel.vz *= 0.5;
        onHit?.(head, kernel);
      }
      const ground = this.ground(room, kernel.x, kernel.z) + 0.03;
      if (kernel.y < ground) {
        kernel.y = ground;
        if (kernel.vy < -1.8) { kernel.vy *= -0.3; kernel.vx *= 0.55; kernel.vz *= 0.55; } else { kernel.still = true; kernel.age = 0; }
      }
    }
    // Swept up after a while.
    this.list = this.list.filter((kernel) => !kernel.still || kernel.age < 7);
    this.list.forEach((kernel, index) => {
      const size = kernel.still ? Math.min(1, 7 - kernel.age) : 1;
      this.spot.makeRotationY(kernel.spin).scale({ x: size, y: size, z: size }).setPosition(kernel.x, kernel.y, kernel.z);
      this.mesh.setMatrixAt(index, this.spot);
    });
    this.mesh.count = this.list.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    return moving || this.list.length > 0;
  }
}

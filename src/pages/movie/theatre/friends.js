import { BoxGeometry, BufferAttribute, ConeGeometry, CylinderGeometry, DynamicDrawUsage, Euler, InstancedBufferAttribute, InstancedMesh, Matrix4, Quaternion, ShaderMaterial, SphereGeometry, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { faceAtlas, lookOf } from "@/pages/movie/theatre/faces";
import { seatPosition } from "@/pages/movie/theatre/rooms";
import { FINISH } from "@/pages/movie/theatre/surfaces";

/*
  The friends who watch with you: a big round head with a silly face, a belly, arms
  and legs like rubber hoses, and a bucket of popcorn they keep eating from. All of
  them are one drawing. Every corner knows which part of the body it belongs to, and
  the shader moves the parts: the head turns where its owner really looks, a hand
  travels from the bucket to the mouth, and whoever talks bounces, the top of their
  head flapping open at the mouth like a puppet's.
  Somebody who gets up and flies around the hall is drawn where they really are, and
  in the air nobody holds their body: it hangs from the head on loose springs, turns
  over when they dive, and the arms and legs trail behind.
*/
export const MOST = 120;
const HEAD = [0, 1.2, 0.01];
const R = 0.178;
// Where the head comes apart to talk, as a share of its radius: between two rings of the ball.
const SPLIT = -0.35;
// The head the hats were cut for.
const HEAD_CUT = 0.15;
const C = HEAD_CUT;
const PART = { shirt: 0, face: 1, neck: 2, hand: 3, hold: 4, bucket: 5, corn: 6, kernel: 7, ear: 8, legR: 9, shoeR: 10, armR: 11, armL: 12, legL: 13, shoeL: 14, hat: 20 };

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

// A hose: round its own middle in x and z, from 0 to 1 along y. The shader bends it.
const hose = (thick, thin) => new CylinderGeometry(thin, thick, 1, 10, 9, true).translate(0, 0.5, 0);

function body() {
  const parts = [];
  const add = (part, ...shapes) => shapes.forEach((shape) => parts.push(tagged(shape, part)));
  // Shoulders, chest and a belly that has seen a few films.
  add(PART.shirt, ball(0.2, 0, 0.72, 0.05, [1.02, 1.3, 0.68], [20, 14]), ball(0.19, 0, 0.62, -0.015, [1.06, 0.86, 0.86], [18, 12]), ball(0.2, 0, 0.9, 0.05, [1.12, 0.44, 0.6], [16, 10]));
  add(PART.neck, new CylinderGeometry(0.052, 0.064, 0.12, 12).translate(0, 1.0, 0.03));
  add(PART.face, onHead(new SphereGeometry(R, 34, 24)));
  add(PART.ear, onHead(ball(0.046, -R, 0, 0, [0.55, 1, 0.8], [10, 8])), onHead(ball(0.046, R, 0, 0, [0.55, 1, 0.8], [10, 8])));
  add(PART.legR, hose(0.074, 0.052)); add(PART.legL, hose(0.074, 0.052));
  add(PART.armR, hose(0.058, 0.04)); add(PART.armL, hose(0.058, 0.04));
  for (const part of [PART.shoeR, PART.shoeL]) add(part, ball(0.078, 0, 0.004, -0.045, [0.86, 0.72, 1.55], [12, 8]), new BoxGeometry(0.115, 0.026, 0.22).translate(0, -0.045, -0.045));
  // The bucket sits on the lap, heaped.
  add(PART.bucket, new CylinderGeometry(0.1, 0.07, 0.2, 24).translate(0, 0.7, -0.2));
  const heap = [[0, 0.82, 0, 0.05], [0.05, 0.81, 0.02, 0.04], [-0.05, 0.81, 0.01, 0.042], [0.01, 0.81, -0.055, 0.04], [-0.02, 0.815, 0.055, 0.038], [0.04, 0.845, -0.02, 0.034], [-0.035, 0.85, -0.015, 0.036], [0.005, 0.87, 0.015, 0.034]];
  add(PART.corn, ...heap.map(([x, y, z, size]) => ball(size, x, y, z - 0.2, [1, 0.86, 1], [8, 6])));
  add(PART.hold, ball(0.058, -0.125, 0.71, -0.2, [0.8, 1, 1], [12, 9]));
  // The hand that eats, and what it carries, start at nothing: the shader puts them where they are.
  add(PART.hand, ball(0.058, 0, 0, 0, [1, 0.9, 1], [12, 9]), ball(0.024, -0.05, 0.02, -0.01, [1, 1.3, 1], [8, 6]));
  add(PART.kernel, ball(0.03, 0, 0.055, -0.012, [1, 0.86, 1], [8, 6]));

  // Hats are cut for a head of 0.15 and stretched to this one.
  const hat = (index, ...shapes) => add(PART.hat + index, ...shapes.map((shape) => onHead(shape.scale(R / HEAD_CUT, R / HEAD_CUT, R / HEAD_CUT))));
  hat(1, cap(C * 1.045, 1.72, 0.52));
  hat(2, ball(0.2, 0, 0.085, 0.07, [1, 0.96, 1], [20, 14]));
  hat(3, cap(C * 1.08, 1.42, 0.3), ball(0.048, 0, C * 1.14, 0.045));
  hat(4, new ConeGeometry(0.085, 0.27, 20).translate(0, C * 0.9 + 0.135, 0).rotateZ(-0.2), ball(0.03, 0, C * 0.9 + 0.28, 0).rotateZ(-0.2));
  hat(5, cap(C * 1.07, 1.38, 0.24), new CylinderGeometry(0.115, 0.115, 0.014, 20, 1, false, Math.PI / 2, Math.PI).translate(0, 0.065, -0.115));
  hat(6, new CylinderGeometry(0.108, 0.1, 0.21, 24).translate(0, C * 0.8 + 0.105, 0.01), new CylinderGeometry(0.175, 0.175, 0.016, 28).translate(0, C * 0.8, 0.01));
  hat(7, ...Array.from({ length: 6 }, (_, index) => { const lean = -0.85 + index * 0.4; return new ConeGeometry(0.032, 0.13, 8).translate(0, C + 0.045, 0).rotateX(lean); }));
  hat(8, cap(C * 1.045, 1.6, 0.45), ball(0.068, -0.125, 0.125, 0.02), ball(0.068, 0.125, 0.125, 0.02));
  // A helmet with horns, a popcorn bucket worn as a hat, and a duck.
  hat(9, cap(C * 1.08, 1.4, 0.2), ...[-1, 1].map((side) => new ConeGeometry(0.034, 0.15, 12).translate(0, 0.075, 0).rotateZ(side * -0.62).translate(side * 0.125, 0.09, 0)));
  hat(10, new CylinderGeometry(0.105, 0.15, 0.2, 24).translate(0, C * 0.55 + 0.1, 0.01).rotateZ(0.12));
  hat(11, ball(0.078, 0, C + 0.05, 0.02, [0.92, 0.72, 1.25], [14, 10]), ball(0.05, 0, C + 0.125, -0.045, [1, 1, 1], [12, 9]), new ConeGeometry(0.022, 0.05, 8).rotateX(-Math.PI / 2).translate(0, C + 0.12, -0.108));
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
  attribute vec4 spot;  // row, seat, how wet, how far through a throw
  attribute vec4 limp;  // where loose limbs hang, seen from the body, and how loose they are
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
  varying float vLow;
  varying float vWet;
  varying float vOwn;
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
    float loose = limp.w;
    float toss = spot.w;
    vLow = 0.5 + 0.5 * smoothstep(0.3, 0.95, position.y);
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
    // Where both hands and feet are: at work in a seat, trailing behind in the air.
    vec3 hang = limp.xyz;
    vec3 wave = vec3(sin(uTime * 5.1 + own * 30.0), sin(uTime * 4.3 + own * 11.0), sin(uTime * 6.2 + own * 50.0)) * 0.07 * lively * loose;
    vec3 mouth = H + nod * vec3(0.0, -0.085, -0.19);
    vec3 shoulderR = vec3(0.195, 0.89, 0.05);
    vec3 shoulderL = vec3(-0.195, 0.89, 0.05);
    vec3 handR = mix(vec3(0.13, 0.89, -0.2), mouth + vec3(0.03, -0.035, -0.03), up) + vec3(0.08, 0.0, -0.05) * sin(3.1416 * up);
    handR = mix(handR, shoulderR + hang * 0.42 + vec3(0.07, 0.0, 0.0) + wave, loose);
    // A throw: back behind the ear, then forward and through.
    vec3 back = vec3(0.34, 1.2, 0.2);
    vec3 over = vec3(0.2, 1.22, -0.42);
    float wind = smoothstep(0.0, 0.3, toss) * (1.0 - smoothstep(0.3, 0.46, toss));
    float gone = smoothstep(0.3, 0.46, toss) * (1.0 - smoothstep(0.62, 1.0, toss));
    handR = mix(mix(handR, back, wind), over, gone);
    vec3 handL = mix(vec3(-0.125, 0.71, -0.2), shoulderL + hang * 0.42 - vec3(0.07, 0.0, 0.0) - wave.yzx, loose);
    vec3 held = handL - vec3(-0.125, 0.71, -0.2);
    if ((part > 2.5 && part < 3.5) || (part > 6.5 && part < 7.5)) {
      float carried = part > 6.5 ? step(0.03, up) * step(t, 0.17) * (1.0 - loose) * step(toss, 0.001) : 1.0;
      at = handR + position * carried;
      vLow = 0.95;
    }
    if (part > 3.5 && part < 6.5) at += held;
    bool legs = (part > 8.5 && part < 10.5) || part > 12.5 && part < 14.5;
    if (legs || (part > 10.5 && part < 12.5)) {
      float side = part > 11.5 ? -1.0 : 1.0;
      vec3 from; vec3 knee; vec3 to;
      if (legs) {
        from = vec3(side * 0.095, 0.54, 0.0);
        // Seated: over the edge and down. Whoever laughs or talks swings their feet.
        to = vec3(side * 0.1, 0.085, -0.42) + vec3(0.0, 0.0, 0.05) * sin(uTime * 2.1 + own * 17.0 + side) * lively * (0.25 + talk);
        knee = vec3(side * 0.13, 0.66, -0.52);
        vec3 far = from + hang * 0.52 + vec3(side * 0.09, 0.0, 0.0) + wave.zxy * side * 1.5;
        to = mix(to, far, loose);
        knee = mix(knee, mix(from, far, 0.5) + vec3(side * 0.1, 0.0, -0.12), loose);
      } else {
        from = side > 0.0 ? shoulderR : shoulderL;
        to = side > 0.0 ? handR : handL;
        // The elbow drops out and down, further the closer the hand is.
        float slack = 0.42 - min(0.4, distance(from, to));
        knee = mix(from, to, 0.5) + vec3(side * (0.09 + slack * 0.5), -0.1 - slack * 0.4, 0.06) * mix(1.0, 0.5, loose);
      }
      bool shoe = (part > 9.5 && part < 10.5) || part > 13.5;
      if (shoe) {
        // Toes follow the shin once nothing is under them.
        float tip = loose * clamp(1.1 + hang.y, 0.0, 1.6);
        at = to + turnX(-tip) * position;
        face = turnX(-tip) * normal;
        vLow = 0.7;
      } else {
        float s = position.y;
        vec3 along = normalize(mix(knee - from, to - knee, s) + 0.0001);
        vec3 one = normalize(cross(along, vec3(0.0, 0.31, 0.95)));
        vec3 two = cross(one, along);
        at = mix(mix(from, knee, s), mix(knee, to, s), s) + one * position.x + two * position.z;
        face = one * normal.x + two * normal.z;
        vLow = legs ? 0.62 + 0.25 * s : 0.92;
      }
    }
    // Breathing, and a bounce for whoever is talking.
    if (!legs) at.y += (0.005 * sin(uTime * 1.6 + own * 20.0) * lively + 0.022 * talk * abs(sin(uTime * 9.0 + own * 9.0))) * smoothstep(0.5, 0.9, at.y);

    float here = who.w;
    vec3 crown = (modelMatrix * instanceMatrix * vec4(H, 1.0)).xyz;
    // Your own head would sit right in front of your eyes, and so would whoever flies into them.
    here *= head.w > 0.5 ? smoothstep(0.55, 1.15, distance(cameraPosition, crown)) : smoothstep(0.4, 0.85, distance(cameraPosition, crown));
    float ahead = max(step(spot.x + 0.5, uMine.x) * min(uMine.z, 1.0), uMine.z - 1.0);
    here *= 1.0 - ahead;
    at = mix(vec3(0.0, 0.5, 0.0), H, loose) + (at - mix(vec3(0.0, 0.5, 0.0), H, loose)) * here;

    vLocal = position;
    vPart = part;
    vKind = who.x;
    vWet = spot.z;
    vOwn = own;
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
  varying float vLow;
  varying float vWet;
  varying float vOwn;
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
      if (abs(vPart - 30.0) < 0.5) { tone = mix(vec3(0.6, 0.012, 0.02), vec3(0.86, 0.84, 0.8), step(0.0, sin(atan(vRel.x, vRel.z) * 8.0))); shine = 0.25; }
      if (abs(vPart - 31.0) < 0.5) { tone = vRel.z < -0.6 && vRel.y > 1.5 ? vec3(0.85, 0.22, 0.02) : vec3(0.95, 0.62, 0.03); shine = 0.5; }
      if (abs(vPart - 29.0) < 0.5 && abs(vRel.x) > 0.62 && vRel.y > 0.4) tone = vec3(0.8, 0.74, 0.6);
    } else if (abs(vPart - 10.0) < 0.5 || abs(vPart - 14.0) < 0.5) { tone = vLocal.y < -0.032 ? vec3(0.8) : vShirt.gbr * 0.7 + 0.02; shine = 0.12; }
    else if (abs(vPart - 9.0) < 0.5 || abs(vPart - 13.0) < 0.5) tone = vec3(0.022, 0.026, 0.05) + vShirt.bgr * 0.04;
    else if (vPart > 10.5) tone = mix(vShirt * 0.94, vSkin, step(0.46, vLocal.y));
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
    // Shirts: plain, striped, or with a dot of another colour.
    if (vPart < 0.5) {
      float cut = fract(vOwn * 5.37);
      if (cut > 0.68) tone = mix(tone, tone * 0.25 + vShirt.brg * 0.7 + 0.02, step(0.5, fract(vLocal.y * 13.0)));
      else if (cut > 0.4 && vLocal.z < 0.0) tone = mix(tone, vec3(0.85, 0.8, 0.7), 1.0 - step(0.075, length(vec2(vLocal.x, (vLocal.y - 0.76)))));
    }
    // Somebody threw their drink.
    float drip = vWet * smoothstep(0.35, 0.6, 0.5 + 0.5 * sin(vAt.x * 60.0 + vOwn * 40.0) * sin(vAt.y * 9.0 + vAt.x * 21.0));
    tone = mix(tone, tone * vec3(0.4, 0.2, 0.1), 0.35 * vWet + 0.5 * drip);
    shine += 0.35 * vWet;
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
    float low = vLow;
    gl_FragColor = vec4(finish(tone * lit * low + shine * rim * (screen + house)), 1.0);
  }
`;

const euler = new Euler();
const sized = new Matrix4();
const spun = new Quaternion();
const arm = new Vector3();
const pulled = new Vector3();

export class Friends {
  constructor(shared, { calm = false, fine = true } = {}) {
    const geometry = body();
    const slot = (name, size) => { const data = new InstancedBufferAttribute(new Float32Array(MOST * size), size).setUsage(DynamicDrawUsage); geometry.setAttribute(name, data); return data; };
    this.data = { who: slot("who", 4), head: slot("head", 4), skin: slot("skin", 3), shirt: slot("shirt", 3), hair: slot("hair", 3), spot: slot("spot", 4), limp: slot("limp", 4) };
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
        friend = { id: person.id, shown: this.calm ? 1 : 0, speed: 0, yaw: 0, pitch: 0, turn: 0, lift: 0, talk: 0, loud: 0, hit: 0, wet: 0, throwing: 0, air: null, loose: 0, tilt: 0, tiltSpeed: 0, roll: 0, rollSpeed: 0, hang: [0, -1, 0], hangSpeed: [0, 0, 0], was: null, grown: 1, own: (person.look % 997) / 997, matrix: new Matrix4() };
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
  // "behind" the door they grow, see grow() in doorway.js.
  fly(id, at, { behind = false, size = 1 } = {}) { const friend = this.find(id); if (friend) { friend.behind = behind; friend.size = size; } if (friend && (at || friend.air)) { friend.air = at ? { x: at.x, y: at.y, z: at.z } : null; this.dirty = true; } }
  // You yourself are exactly where the camera is.
  carry(at, yaw, pitch = 0) {
    const friend = this.list.find((known) => known.me);
    if (!friend || (!at && !friend.air)) return;
    friend.air = at ? { x: at.x, y: at.y, z: at.z } : null;
    if (at) { friend.turn = yaw; friend.lift = pitch; friend.pos = { x: at.x, y: at.y - HEAD[1], z: at.z }; friend.spin = yaw; }
    this.dirty = true;
  }
  // Hit on the head: 0 popcorn, 1 a drink, 2 a slipper.
  bonk(id, { kind = 0, vx = 0, vz = 0 } = {}) {
    const friend = this.find(id);
    if (!friend) return;
    friend.hit = Math.max(friend.hit, kind === 0 ? 0.55 : 1.25);
    if (kind === 1) friend.wet = 1;
    if (kind === 2) { friend.tiltSpeed += 5 + Math.abs(vz) * 0.2; friend.rollSpeed += Math.sign(vx || 1) * 5; }
    this.dirty = true;
  }
  // Their arm goes with what they throw.
  fling(id) { const friend = this.find(id); if (friend) { friend.throwing = 0.001; this.dirty = true; } }
  // Heads, for whatever flies through the hall.
  heads() { return this.list.filter((friend) => friend.shown > 0.5 && friend.at).map((friend) => ({ id: friend.id, me: friend.me, ...friend.at })); }
  each(visit) { for (const friend of this.list) if (friend.pos) visit(friend.id, friend.pos); }
  // The body hangs from the head, so tipping it over leaves the eyes where they are.
  settle(friend, bob) {
    this.stand(friend, bob);
    if (friend.me || !(friend.grown > 1.01)) return;
    // Larger all round the eyes, which stay where they are.
    const { x, y, z } = friend.at;
    const big = friend.grown;
    friend.matrix.premultiply(sized.makeScale(big, big, big).setPosition(x * (1 - big), y * (1 - big), z * (1 - big)));
  }
  stand(friend, bob) {
    const { x, y, z } = friend.pos;
    if (friend.loose || friend.tilt || friend.roll) {
      spun.setFromEuler(euler.set(friend.tilt, friend.spin, friend.roll, "YXZ"));
      // Loose in the air it swings round the head, in a seat round the hips.
      const pin = [0, 0.5 + (HEAD[1] - 0.5) * friend.loose, HEAD[2] * friend.loose];
      arm.set(-pin[0], -pin[1], -pin[2]).applyQuaternion(spun);
      friend.matrix.makeRotationFromQuaternion(spun).setPosition(x + arm.x, y + bob + pin[1] + arm.y, z + arm.z);
      arm.set(...HEAD).applyMatrix4(friend.matrix);
      friend.at = { x: arm.x, y: arm.y, z: arm.z };
      return;
    }
    friend.matrix.makeRotationY(friend.spin).setPosition(x, y + bob, z);
    friend.at = { x, y: y + bob + HEAD[1], z };
  }
  // Loose springs for the body and whatever hangs from it. True while it still swings.
  swing(friend, delta) {
    const flying = Boolean(friend.air) && !this.calm;
    const { pos } = friend;
    const was = friend.was || pos;
    const speed = delta > 0 ? ["x", "y", "z"].map((axis) => Math.max(-14, Math.min(14, (pos[axis] - was[axis]) / delta))) : [0, 0, 0];
    friend.was = { ...pos };
    const [sin, cos] = [Math.sin(friend.spin), Math.cos(friend.spin)];
    const ahead = -speed[0] * sin - speed[2] * cos;
    const across = speed[0] * cos - speed[2] * sin;
    // Looking down turns them right over: past flat, feet up in the air.
    const lean = flying ? Math.max(-2.7, Math.min(0.9, (friend.lift < 0 ? friend.lift * 1.95 : friend.lift * 0.6) - ahead * 0.055)) : 0;
    const bank = flying ? Math.max(-0.9, Math.min(0.9, -across * 0.09)) : 0;
    const [pull, drag] = flying ? [34, 4.2] : [90, 9];
    friend.tiltSpeed += ((lean - friend.tilt) * pull - friend.tiltSpeed * drag) * delta;
    friend.tilt += friend.tiltSpeed * delta;
    friend.rollSpeed += ((bank - friend.roll) * pull - friend.rollSpeed * drag) * delta;
    friend.roll += friend.rollSpeed * delta;
    const still = Math.abs(friend.tiltSpeed) + Math.abs(friend.rollSpeed) < 0.01 && Math.abs(lean - friend.tilt) + Math.abs(bank - friend.roll) < 0.002;
    if (still) { friend.tilt = lean; friend.roll = bank; friend.tiltSpeed = 0; friend.rollSpeed = 0; }
    if (!flying && friend.loose < 0.002) { friend.loose = 0; return !still; }
    friend.loose += ((flying ? 1 : 0) - friend.loose) * (1 - Math.exp(-delta * 7));
    // Down, and away from where they are going, seen from the body itself.
    pulled.set(-speed[0] * 0.17, -1 - speed[1] * 0.17, -speed[2] * 0.17).applyQuaternion(spun.setFromEuler(euler.set(friend.tilt, friend.spin, friend.roll, "YXZ")).invert());
    if (pulled.length() > 1) pulled.normalize();
    [pulled.x, pulled.y, pulled.z].forEach((goal, axis) => {
      friend.hangSpeed[axis] += ((goal - friend.hang[axis]) * 70 - friend.hangSpeed[axis] * 4.6) * delta;
      friend.hang[axis] += friend.hangSpeed[axis] * delta;
    });
    return true;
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
      near(friend, "yaw", friend.air ? 0 : Math.max(-2.5, Math.min(2.5, friend.turn)), 9); near(friend, "pitch", friend.air ? Math.max(-1.1, Math.min(1.1, friend.lift - friend.tilt)) : friend.lift, 9); near(friend, "talk", friend.loud, 14);
      if (friend.hit > 0.02) { friend.hit *= Math.exp(-delta * 3.2); moving = true; } else friend.hit = 0;
      if (friend.wet > 0.02) { friend.wet *= Math.exp(-delta * 0.22); moving = true; } else friend.wet = 0;
      if (friend.throwing) { friend.throwing += delta / 0.62; moving = true; if (friend.throwing >= 1) friend.throwing = 0; }
      near(friend, "grown", friend.air ? friend.size || 1 : 1, 3);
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
      if (this.swing(friend, Math.min(delta, 0.033))) moving = true;
      this.settle(friend, friend.air && !this.calm ? 0.05 * Math.sin(this.clock * 2.3 + friend.own * 20) : 0);
    }
    this.list = this.list.filter((friend) => friend.goal > 0 || friend.shown > 0.02);
    this.write();
    this.dirty = false;
    this.moving = moving;
    return moving;
  }

  write() {
    const { who, head, skin, shirt, hair, spot, limp } = this.data;
    this.list.forEach((friend, index) => {
      const { style } = friend;
      this.mesh.setMatrixAt(index, friend.matrix);
      who.setXYZW(index, style.face, style.hat, friend.own, Math.max(0, friend.shown));
      // Popcorn to the head: it rocks for a moment.
      const rock = friend.hit ? friend.hit * Math.sin(this.clock * 24) : 0;
      head.setXYZW(index, friend.yaw + rock * 0.3, friend.pitch - Math.abs(rock) * 0.45, Math.max(friend.talk, Math.min(1, friend.hit * 1.4)), friend.me ? 1 : 0);
      skin.setXYZ(index, ...style.skin); shirt.setXYZ(index, ...style.shirt); hair.setXYZ(index, ...style.hair);
      spot.setXYZW(index, friend.row, friend.seat, friend.wet, friend.throwing);
      limp.setXYZW(index, ...friend.hang, friend.loose);
    });
    this.mesh.count = this.list.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    Object.values(this.data).forEach((data) => { data.needsUpdate = true; });
  }

  dispose() { this.faces.dispose(); this.mesh.geometry.dispose(); this.material.dispose(); }
}

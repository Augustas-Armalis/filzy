import { AddEquation, BufferAttribute, BufferGeometry, CustomBlending, DoubleSide, FrontSide, Mesh, OneFactor, ShaderMaterial, Vector2, Vector3, Vector4, ZeroFactor } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { DANCER, SCREEN } from "@/pages/movie/theatre/stadium/doors";

/*
  The light of the show. Nothing here is a real lamp: a few pools of colour wander
  over the crowd, the big screen glows, and every surface asks the same function
  how much of that reaches it.
*/
export const POOLS = 6;
export function createGlow(shared, { light, calm }) {
  return {
    uTime: { value: 0 },
    // Beats since the song began, with their fraction.
    uBeat: { value: 0 },
    // 1 right on a beat, gone before the next. Stays 0 for people who want calm.
    uPulse: { value: 0 },
    uStill: { value: calm ? 1 : 0 },
    uColors: { value: [new Vector3(1, 0.1, 0.5), new Vector3(0.1, 0.5, 1), new Vector3(1, 0.6, 0.1)] },
    uScreenGlow: { value: new Vector3(0.8, 0.5, 0.9) },
    uPool: { value: Array.from({ length: light ? 3 : POOLS }, () => new Vector4()) },
    uPixels: shared.uPixels,
    uConfetti: { value: 0 },
    uFire: { value: 0 },
    uLaser: { value: 0 },
    // How far the show has come, see the acts in show.js: the light on the star, then
    // everything else, running out over the crowd as a wave, and one swell of white.
    uStage: { value: 0 },
    uParty: { value: 0 },
    uWave: { value: 0 },
    uFlash: { value: 0 },
    uPhones: { value: 0 },
    // Fireworks: seconds since the first one, and how many of them there are.
    uSky: { value: new Vector2(0, 0) },
    // The last thing that fell into the crowd: where, and how long ago.
    uHit: { value: new Vector4(0, 0, 99, 0) },
  };
}

export const COMMON = (glow) => /* glsl */ `
  uniform float uTime;
  uniform float uBeat;
  uniform float uPulse;
  uniform float uStill;
  uniform float uStage;
  uniform float uParty;
  uniform float uWave;
  uniform float uFlash;
  uniform vec3 uColors[3];
  uniform vec3 uScreenGlow;
  uniform vec4 uPool[${glow.uPool.value.length}];
  float hash(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
  float hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  vec3 paletteOf(float n) { float k = mod(floor(n), 3.0); return k < 0.5 ? uColors[0] : k < 1.5 ? uColors[1] : uColors[2]; }
  const vec2 STAR = vec2(${DANCER.x.toFixed(1)}, ${DANCER.z.toFixed(1)});
  // 0 in the dark, 1 where the show has arrived.
  float party(vec3 at) { return uParty * smoothstep(0.0, 22.0, uWave - distance(at.xz, STAR)); }
  vec3 lit(vec3 at, vec3 n) {
    float on = party(at);
    vec3 to = vec3(clamp(at.x, -26.0, 26.0), clamp(at.y + 8.0, 2.0, 40.0), ${SCREEN.z.toFixed(1)}) - at;
    float far = dot(to, to);
    vec3 light = uScreenGlow * max(dot(n, to * inversesqrt(far)) + 0.2, 0.0) * 2600.0 / (far + 1100.0) * 0.55;
    for (int i = 0; i < ${glow.uPool.value.length}; i++) {
      vec2 off = at.xz - uPool[i].xy;
      light += paletteOf(float(i)) * exp(-dot(off, off) / (uPool[i].z * uPool[i].z)) * uPool[i].w * on * (0.45 + 0.55 * max(n.y, 0.0));
    }
    // What the light on the star throws back at the first rows.
    vec2 off = at.xz - STAR;
    light += vec3(0.5, 0.52, 0.6) * uStage * (1.0 - 0.7 * on) * exp(-dot(off, off) / 420.0);
    return light + mix(vec3(0.016, 0.008, 0.04), vec3(0.075, 0.04, 0.13), n.y * 0.5 + 0.5) * (0.3 + 0.7 * on) + vec3(0.9, 0.85, 1.0) * uFlash * on * 0.55;
  }
  vec3 finish(vec3 x) { x = max(x * 0.9, 0.0); return pow(clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0), vec3(1.0 / 2.2)); }
`;

// Adds light and leaves the canvas as solid as it was.
export const ADD = {
  transparent: true, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation,
  blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
};

export const shade = (glow, { vertex, fragment, uniforms, bothSides = false, ...rest }) => new ShaderMaterial({
  vertexShader: `${COMMON(glow)}\n${vertex}`,
  fragmentShader: `${COMMON(glow)}\n${fragment}`,
  uniforms: { ...glow, ...uniforms },
  side: bothSides ? DoubleSide : FrontSide,
  ...rest,
});

/* Painted blocks: every corner carries its colour and how much it glows by itself. */
export function paint(geometry, tint, shine = 0) {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  flat.deleteAttribute("uv");
  const { count } = flat.attributes.position;
  const values = new Float32Array(count * 4);
  for (let i = 0; i < count; i += 1) values.set([...tint, shine], i * 4);
  flat.setAttribute("tint", new BufferAttribute(values, 4));
  return flat;
}
export function join(parts) { const merged = mergeGeometries(parts); parts.forEach((part) => part.dispose()); return merged; }

export class Quads {
  constructor() { this.at = []; this.normal = []; this.tint = []; this.uv = []; }
  // Four corners, listed anticlockwise as you look at it.
  add(a, b, c, d, tint = [1, 1, 1], shine = 0, uv = [0, 0, 1, 1]) {
    const face = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new Vector3(d[0] - a[0], d[1] - a[1], d[2] - a[2])).normalize();
    for (const [corner, u, v] of [[a, uv[0], uv[1]], [b, uv[2], uv[1]], [c, uv[2], uv[3]], [a, uv[0], uv[1]], [c, uv[2], uv[3]], [d, uv[0], uv[3]]]) {
      this.at.push(...corner); this.normal.push(face.x, face.y, face.z); this.tint.push(...tint, shine); this.uv.push(u, v);
    }
    return this;
  }
  mesh(material) {
    const geometry = new BufferGeometry();
    for (const [name, list, size] of [["position", this.at, 3], ["normal", this.normal, 3], ["tint", this.tint, 4], ["uv", this.uv, 2]]) geometry.setAttribute(name, new BufferAttribute(new Float32Array(list), size));
    return new Mesh(geometry, material);
  }
}

// Concrete, trusses, speakers.
export const solid = (glow) => shade(glow, {
  vertex: `attribute vec4 tint; varying vec4 vTint; varying vec3 vAt; varying vec3 vFace;
    void main() { vTint = tint; vec4 world = modelMatrix * vec4(position, 1.0); vAt = world.xyz; vFace = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * world; }`,
  fragment: `varying vec4 vTint; varying vec3 vAt; varying vec3 vFace;
    void main() { gl_FragColor = vec4(finish(vTint.rgb * (lit(vAt, normalize(vFace)) + vTint.a)), 1.0); }`,
});

/*
  Toys: the dancer and friends. Smooth vinyl with one big soft highlight, light
  from the front so faces are always seen, and a coloured rim from the show behind.
*/
export const TOY = /* glsl */ `
  vec3 toy(vec3 color, vec3 n, vec3 at, float gloss) {
    vec3 eye = normalize(cameraPosition - at);
    vec3 key = normalize(vec3(-0.35, 0.75, 0.75));
    float front = smoothstep(-0.25, 0.9, dot(n, key));
    vec3 light = vec3(1.0, 0.95, 0.88) * (0.16 + 0.95 * front) + 0.12 * uColors[1] * max(-n.y, 0.0);
    float rim = pow(1.0 - max(dot(n, eye), 0.0), 3.0);
    vec3 half_ = normalize(key + eye);
    float spark = pow(max(dot(n, half_), 0.0), 60.0) * 1.4 + pow(max(dot(n, half_), 0.0), 9.0) * 0.12;
    float on = max(party(at), uStage * smoothstep(9.0, 5.0, length(at.xz - STAR)));
    return on * (color * light + rim * mix(uColors[0], uColors[1], n.x * 0.5 + 0.5) * (0.5 + 0.35 * uPulse) + spark * gloss) + color * 0.008;
  }
`;
export const vinyl = (glow, extra = "") => shade(glow, {
  vertex: `attribute vec4 tint; varying vec4 vTint; varying vec3 vAt; varying vec3 vFace; varying vec3 vOwn;
    void main() { vTint = tint; vOwn = position; vec4 world = modelMatrix * vec4(position, 1.0); vAt = world.xyz; vFace = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * world; }`,
  fragment: `${TOY} varying vec4 vTint; varying vec3 vAt; varying vec3 vFace; varying vec3 vOwn;
    void main() { vec3 color = vTint.rgb; ${extra} gl_FragColor = vec4(finish(toy(color, normalize(gl_FrontFacing ? vFace : -vFace), vAt, vTint.a)), 1.0); }`,
  bothSides: true,
});

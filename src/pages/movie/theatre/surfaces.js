import { AddEquation, CustomBlending, DataTexture, DoubleSide, FrontSide, NoBlending, OneFactor, OneMinusSrcAlphaFactor, RGBAFormat, ShaderMaterial, Vector2, Vector3, Vector4, ZeroFactor } from "three";
import { material } from "@/pages/movie/theatre/textures";

/*
  One shader lights every surface.

  Shadows come from one small drawing: the hall from straight above, storing how
  high everything is (see "heights" in engine.js). Seats and steps hardly move, so
  it is drawn once. From it a surface can tell three things: how much of the air
  around it is walled in (soft dark corners, gaps between seats), whether something
  hangs over it (hard shade from the lamps above) and whether a row in front stands
  between it and the screen.

  The screen is a real area light, cut into six patches that carry the colours
  of the picture, so the left wall glows with the left side of the film. The same
  picture is mirrored in everything with a shine: leather, lacquer, the polished
  floor. A mirrored ray either hits the screen or it does not, so that costs one
  texture read instead of a second drawing of the hall.

  The house lights are a grid of narrow downlights, a few soft lamps and lights
  that wash up the walls. Doing it by hand instead of with stock lights keeps
  phones cool, and lets everything dim to real black like a real dimmer.
*/
export const LAMPS = 6;
const maps = new Map();
const mapOf = (kind) => { if (!maps.has(kind)) maps.set(kind, material(kind)); return maps.get(kind); };
const blank = () => { const texture = new DataTexture(new Uint8Array([90, 82, 74, 255]), 1, 1, RGBAFormat); texture.needsUpdate = true; return texture; };

export function createShared() {
  return {
    uZone: { value: Array.from({ length: 6 }, () => new Vector3(1, 1, 1)) },
    uZoneAt: { value: Array.from({ length: 6 }, () => new Vector3()) },
    uZoneArea: { value: 1 },
    // What is on the screen, twice, so one picture can melt into the next.
    uPicture: { value: blank() },
    uPictureNext: { value: blank() },
    uPictureMix: { value: 0 },
    uPictureGain: { value: new Vector2(1, 1) },
    // Width, height, middle of the part of the screen in use.
    uScreen: { value: new Vector3(1, 1, 1) },
    uGlow: { value: 0 },
    uLamp: { value: Array.from({ length: LAMPS }, () => new Vector4()) },
    uLampColor: { value: new Vector3(1, 0.72, 0.45) },
    // Downlights: distance between them across and along, height, strength.
    uDown: { value: new Vector4(5, 5, 10, 0) },
    // How far they reach to the sides, first and last row of them, where the first one hangs.
    uDownEdge: { value: new Vector4(10, 0, 30, 0) },
    uHouse: { value: 1 },
    // How bright the projection booth looks from where you are.
    uBooth: { value: 0.2 },
    uAmbient: { value: 0.02 },
    uPresence: { value: 1 },
    // 1 while the browser mirrors the moving picture itself, see Theatre.jsx.
    uLive: { value: 0 },
    // The light of the moving film itself. The browser blurs the film over the whole
    // window below the canvas, and every surface lets through as much of it as the
    // screen would throw on it. x: 1 while that is so. See "rays" in Theatre.jsx.
    uRays: { value: 0 },
    // Where the film lies in the window, in pixels: its middle and half its size.
    uFilm: { value: new Vector4(0, 0, 1, 1) },
    // How far the browser blurs it, in the same pixels.
    uFilmBlur: { value: 1 },
    // How much brighter both blurs make it, measured in the browser, see .af-room__rays.
    uFilmLift: { value: 1 },
    uFilmFade: { value: 1 },
    uFilmAside: { value: 0 },
    uFilmRoom: { value: new Vector2(1, 1) },
    // The polished floor in front of the screen: half its width, its height, how far it goes.
    uPolished: { value: new Vector3(1, 0, 0) },
    // How strongly light bounces from wall to wall.
    uBounce: { value: 0 },
    // 1 while the picture moves. Walls only know stills of it, so they show its
    // colours and not a sharp picture that is no longer on the screen.
    uMoving: { value: 0 },
    uTime: { value: 0 },
    // The hall seen from above, how high everything is. All shadows come from it.
    uHeights: { value: blank() },
    // Half its width, its depth, its height, how strong the shadows are.
    uHall: { value: new Vector4(10, 30, 10, 0) },
    uCurtain: { value: 1 },
    uCurtainFrom: { value: new Vector4(1, 1, 1, 0) },
    // x: the chosen row, y: the chosen seat, z: how far rows in front are lowered, w: how many people show.
    uMine: { value: new Vector4(-1, -1, 0, 0) },
    // Seats lit up under the pointer: row, seat, strength.
    uHot: { value: [new Vector3(-9, -9, 0), new Vector3(-9, -9, 0), new Vector3(-9, -9, 0)] },
  };
}

export const FINISH = /* glsl */ `
  uniform float uPresence;
  uniform float uTime;
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  // Film-like contrast: black stays black, bright parts roll off. Dark rooms show
  // every step between two shades, so a little noise hides them.
  vec3 finish(vec3 light) {
    vec3 x = max(light * uPresence * 0.82 - 0.0004, 0.0);
    vec3 color = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
    color = pow(color, vec3(1.0 / 2.2));
    float noise = hash(gl_FragCoord.xy) + hash(gl_FragCoord.xy + 71.7) - 1.0;
    float lit = smoothstep(0.0, 0.03, max(color.r, max(color.g, color.b)));
    return max(color + noise * 1.7 / 255.0 * lit, 0.0);
  }
`;

const PICTURE = /* glsl */ `
  uniform sampler2D uPicture;
  uniform sampler2D uPictureNext;
  uniform float uPictureMix;
  uniform vec2 uPictureGain;
  uniform vec3 uScreen;
  vec3 picture(vec2 uv, float blur) {
    vec3 a = textureLod(uPicture, uv, blur).rgb;
    vec3 b = textureLod(uPictureNext, uv, blur).rgb;
    return mix(a * a * uPictureGain.x, b * b * uPictureGain.y, uPictureMix);
  }
  // What a mirrored ray sees: the screen, softer the rougher the surface.
  vec3 mirrored(vec3 at, vec3 ray, float rough) {
    if (ray.z > -0.015) return vec3(0.0);
    float far = at.z / -ray.z;
    vec2 hit = at.xy + ray.xy * far;
    vec2 uv = vec2(hit.x / uScreen.x, (hit.y - uScreen.z) / uScreen.y) + 0.5;
    float blur = 0.003 + rough * far / uScreen.y;
    vec2 inside = smoothstep(vec2(-blur), vec2(blur), uv) * smoothstep(vec2(-blur), vec2(blur), 1.0 - uv);
    return picture(clamp(uv, 0.01, 0.99), log2(1.0 + blur * 210.0)) * inside.x * inside.y / (1.0 + blur * blur * 2.0);
  }
`;

const VERTEX = /* glsl */ `
  attribute float shade;
  #ifdef SEATED
    attribute vec3 place;
    uniform vec4 uMine;
    uniform vec3 uHot[3];
    varying float vHot;
    varying float vOdd;
  #endif
  #ifdef CURTAIN
    uniform float uCurtain;
    uniform vec4 uCurtainFrom;
  #endif
  varying vec3 vAt;
  varying vec3 vFace;
  varying vec3 vLocal;
  varying vec3 vLocalFace;
  varying vec2 vTurn;
  varying float vShade;
  void main() {
    vec3 at = position;
    vec3 face = normal;
    vShade = shade;
    vTurn = vec2(1.0, 0.0);
    #ifdef CURTAIN
      // position.x runs 0 (outer edge) to 1 (middle), z is the side.
      float side = position.z;
      float half_ = uCurtainFrom.x;
      float gathered = 0.082; // Never in front of the picture.
      float span = half_ * mix(1.02, gathered, uCurtain);
      float folds = 22.0 * 6.2832;
      float phase = position.x * folds + position.y * 0.12;
      float deep = mix(0.11, 0.3, uCurtain) * (0.75 + 0.25 * sin(position.x * 17.0));
      at = vec3(side * (half_ - position.x * span), position.y, uCurtainFrom.y + deep * sin(phase));
      face = normalize(vec3(side * deep * folds * cos(phase) / span, 0.0, 1.0));
      vShade = shade * (0.22 + 0.78 * smoothstep(-1.0, 0.9, sin(phase)));
    #endif
    vLocal = at;
    vLocalFace = face;
    #ifdef USE_INSTANCING
      #ifdef SEATED
        float mine = step(abs(place.x - uMine.x) + abs(place.y - uMine.y), 0.5);
        float ahead = max(step(place.x + 0.5, uMine.x) * min(uMine.z, 1.0), uMine.z - 1.0); // 1 clears the rows in front, 2 every row
        vHot = 0.0;
        for (int i = 0; i < 3; i++) vHot = max(vHot, uHot[i].z * step(abs(place.x - uHot[i].x) + abs(place.y - uHot[i].y), 0.5));
        vOdd = place.z;
        #ifdef PERSON
          float beside = step(abs(place.x - uMine.x), 0.5) * step(abs(place.y - uMine.y), 1.5);
          float here = clamp((uMine.w - place.z) * 6.0, 0.0, 1.0) * (1.0 - max(mine, beside));
          at.y = mix(-0.9, at.y * (0.96 + 0.08 * fract(place.z * 37.0)), here * (1.0 - ahead));
          at.xz *= here;
        #else
          at.y *= 1.0 - ahead;
          vShade *= 0.9 + 0.2 * fract(place.z * 7.0);
        #endif
      #endif
      vec4 world = modelMatrix * instanceMatrix * vec4(at, 1.0);
      vFace = mat3(modelMatrix) * mat3(instanceMatrix) * face;
      vTurn = normalize(vec2(instanceMatrix[0].x, instanceMatrix[0].z));
    #else
      vec4 world = modelMatrix * vec4(at, 1.0);
      vFace = mat3(modelMatrix) * face;
    #endif
    vAt = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const FRAGMENT = /* glsl */ `
  ${FINISH}
  ${PICTURE}
  uniform vec3 uZone[6];
  uniform vec3 uZoneAt[6];
  uniform float uZoneArea;
  uniform float uGlow;
  uniform vec4 uLamp[${LAMPS}];
  uniform vec3 uLampColor;
  uniform vec4 uDown;
  uniform vec4 uDownEdge;
  uniform float uHouse;
  uniform float uAmbient;
  uniform vec3 uTone;
  uniform vec3 uMark;
  uniform float uGloss;
  uniform float uRough;
  uniform float uSheen;
  uniform float uSpill;
  uniform float uBump;
  uniform float uSpan;
  uniform float uLive;
  uniform float uMoving;
  uniform float uMirror;
  uniform float uRays;
  uniform vec4 uFilm;
  uniform float uFilmBlur;
  uniform float uFilmLift;
  uniform float uFilmFade;
  uniform float uFilmAside;
  uniform vec2 uFilmRoom;
  uniform float uBounce;
  uniform vec3 uPolished;
  // How much of the blurred film arrives at this spot of the window, 0 to 1.
  float bell(float x) { float s = sign(x); x = abs(x); float t = 1.0 + x * (0.278393 + x * (0.230389 + x * (0.000972 + x * 0.078108))); t *= t; return s * (1.0 - 1.0 / (t * t)); }
  // A browser mirrors the picture at the window's edges before it blurs, so three
  // images of the film count along each axis.
  float along(float p, float low, float high, float size, float blur) {
    float k = 1.0 / (blur * 1.4142);
    float sum = bell((high - p) * k) - bell((low - p) * k);
    sum += bell((-low - p) * k) - bell((-high - p) * k);
    sum += bell((2.0 * size - low - p) * k) - bell((2.0 * size - high - p) * k);
    return 0.5 * sum;
  }
  float spread(vec2 p, float blur) {
    vec2 low = uFilm.xy - uFilm.zw; vec2 high = uFilm.xy + uFilm.zw;
    return along(p.x, low.x, high.x, uFilmRoom.x, blur) * along(p.y, low.y, high.y, uFilmRoom.y, blur) * uFilmLift;
  }
  float reaches(vec2 p) {
    float near = spread(p, uFilmBlur);
    if (uFilmAside > 0.0) near = mix(near, spread(p, uFilmBlur * 1.4142) * 2.2, uFilmAside);
    return min(near * 0.9, 2.1);
  }
  #ifdef MAPPED
    uniform sampler2D uMap;
  #endif
  #ifdef FLOOR
    uniform sampler2D uFloor;
    uniform vec2 uFloorSize;
  #endif
  #ifdef WASHED
    uniform vec4 uWash;
    uniform vec4 uRake;
  #endif
  #ifdef SEATED
    varying float vHot;
    varying float vOdd;
  #endif
  varying vec3 vAt;
  varying vec3 vFace;
  varying vec3 vLocal;
  varying vec3 vLocalFace;
  varying vec2 vTurn;
  varying float vShade;

  uniform sampler2D uHeights;
  uniform vec4 uHall;
  float heightAt(vec2 p, float blur) { return textureLod(uHeights, vec2(p.x / (uHall.x * 2.0) + 0.5, 1.0 - p.y / uHall.y), blur).r; }
  // x: open air around, y: seen by the lamps above, z: seen by the screen.
  vec3 shadows(vec3 n) {
    vec3 at = vAt + n * 0.025;
    // Where walls, ceiling and screen wall meet.
    vec3 near = vec3(uHall.x - abs(at.x), uHall.z - at.y, min(at.z, uHall.y - at.z));
    vec3 corner = exp(-max(near, 0.0) * 0.95) * (1.0 - smoothstep(0.35, 0.8, abs(n)));
    float open = (1.0 - 0.5 * corner.x) * (1.0 - 0.5 * corner.y) * (1.0 - 0.35 * corner.z);
    float above = at.y - heightAt(at.xz + n.xz * 0.12, 1.5);
    // High on a wall or at the ceiling nothing can throw a shadow.
    if (uHall.w < 0.5 || above > 1.7) return vec3(open, 1.0, 1.0);
    float walled = 0.0;
    float under = 0.0;
    for (int i = 0; i < 4; i++) {
      float turn = float(i) * 1.5708 + 0.6;
      vec2 way = vec2(cos(turn), sin(turn));
      under += smoothstep(0.015, 0.11, heightAt(at.xz + way * 0.045 + n.xz * 0.05, 0.5) - at.y);
      walled += clamp((heightAt(at.xz + (way.yx + n.xz * 0.8) * (i < 2 ? 0.17 : 0.45), i < 2 ? 2.2 : 3.6) - at.y) / (i < 2 ? 0.3 : 0.7), 0.0, 1.0) * 0.27;
    }
    under *= 0.25;
    // Feet of walls, seats and steps.
    float foot = (1.0 - abs(n.y)) * 0.5 * exp(-max(above, 0.0) * 3.2);
    open *= (1.0 - min(walled, 0.93)) * (1.0 - foot) * (1.0 - 0.45 * under);
    float hidden = 0.0;
    if (uGlow > 0.001) {
      // Towards the screen: a big soft light, so shade blurs with distance.
      vec3 to = normalize(vec3(uScreen.x * clamp(at.x / uScreen.x, -0.35, 0.35), uScreen.z + uScreen.y * 0.12, 0.0) - at);
      float far = 0.18;
      for (int i = 0; i < 4; i++) {
        vec3 on = at + to * far;
        hidden = max(hidden, smoothstep(-0.02 - far * 0.05, 0.05 + far * 0.2, heightAt(on.xz, 1.0 + far * 0.9) - on.y));
        far *= 2.2;
      }
    }
    return vec3(open, 1.0 - under * 0.94, 1.0 - hidden * 0.9);
  }

  float disc(vec2 p, float r) { float d = length(p); float w = fwidth(d) + 0.0001; return 1.0 - smoothstep(r - w, r + w, d); }

  void main() {
    vec3 n = normalize(vFace);
    vec3 eye = normalize(cameraPosition - vAt);
    #ifdef BOTH_SIDES
      if (dot(n, eye) < 0.0) n = -n;
    #endif
    vec3 flat_ = n;
    vec3 tone = uTone;
    float gloss = uGloss;
    float open = 1.0;
    #ifdef PERSON
      // Dark, brown and fair hair, plain clothes.
      tone *= mix(vec3(0.45, 0.42, 0.45), vec3(1.5, 1.2, 0.9), pow(fract(vOdd * 53.0), 3.0));
    #endif

    // Texture runs along the two axes a face lies in. Seats use their own axes.
    #ifdef USE_INSTANCING
      vec3 where = vLocal; vec3 side = abs(normalize(vLocalFace));
    #else
      vec3 where = vAt; vec3 side = abs(flat_);
    #endif
    #ifdef SEATED
      where += vOdd * 9.0;
    #endif
    vec2 across; vec3 along; vec3 up;
    if (side.y > 0.62) { across = where.xz; along = vec3(1.0, 0.0, 0.0); up = vec3(0.0, 0.0, 1.0); }
    else if (side.x > 0.62) { across = where.zy; along = vec3(0.0, 0.0, 1.0); up = vec3(0.0, 1.0, 0.0); }
    else { across = where.xy; along = vec3(1.0, 0.0, 0.0); up = vec3(0.0, 1.0, 0.0); }
    #ifdef MAPPED
      vec4 grain = texture2D(uMap, across / uSpan);
      // Up close a second, finer layer keeps cloth from looking blurred.
      float close = 1.0 - smoothstep(0.6, 2.6, length(cameraPosition - vAt));
      if (close > 0.0) grain = mix(grain, grain * 0.45 + texture2D(uMap, across.yx / uSpan * 4.3) * 0.55, close);
      vec2 slope = (grain.xy - 0.5) * 2.0 * uBump;
      #ifdef USE_INSTANCING
        along = vec3(along.x * vTurn.x - along.z * vTurn.y, along.y, along.x * vTurn.y + along.z * vTurn.x);
        up = vec3(up.x * vTurn.x - up.z * vTurn.y, up.y, up.x * vTurn.y + up.z * vTurn.x);
      #endif
      n = normalize(n + along * slope.x + up * slope.y);
      open = 0.45 + 0.75 * grain.z;
      tone *= open;
      gloss *= 0.55 + 0.6 * grain.a;
    #endif

    #if PATTERN == 1
      // Scattered dots, woven into the carpet.
      vec2 cell = vAt.xz * 1.9;
      vec2 id = floor(cell);
      vec2 off = vec2(hash(id), hash(id + 9.0)) * 0.5 - 0.25;
      float dots = disc(fract(cell) - 0.5 - off, 0.055 + 0.07 * hash(id + 3.0));
      vec2 fine = vAt.xz * 4.7 + 0.37;
      dots = max(dots, 0.5 * disc(fract(fine) - 0.5, 0.075) * step(0.45, hash(floor(fine))));
      tone = mix(tone, uMark * open, dots);
    #elif PATTERN == 2
      // Overlapping fans, the way old picture houses had them.
      vec2 cell = vec2(vAt.x * 1.35, (vAt.z + vAt.y * 2.0) * 2.7);
      float line = 0.0;
      for (int i = 0; i < 2; i++) {
        vec2 c = cell + float(i) * vec2(0.5, 1.0);
        vec2 q = vec2(fract(c.x) - 0.5, mod(c.y, 2.0) * 0.5 - 0.02);
        float r = length(q * vec2(1.0, 0.9));
        float w = fwidth(r) + 0.004;
        float ring = abs(fract(r * 6.0) - 0.5) / 6.0;
        line = max(line, (1.0 - smoothstep(0.012, 0.012 + w, ring)) * step(r, 0.5) * step(0.0, q.y));
      }
      tone = mix(tone, uMark * open, line * 0.75);
    #elif PATTERN == 3
      // Small holes in acoustic panels.
      vec2 hole = fract(across * 14.0) - 0.5;
      float fade = 1.0 - smoothstep(0.25, 0.8, fwidth(across.x * 14.0) + fwidth(across.y * 14.0));
      float pit = disc(hole, 0.2) * fade;
      tone *= 1.0 - 0.85 * pit;
      gloss *= 1.0 - pit;
    #endif

    float occlusion = vShade;
    #ifdef FLOOR
      occlusion *= mix(1.0, texture2D(uFloor, vec2(vAt.x / uFloorSize.x + 0.5, vAt.z / uFloorSize.y)).r, step(0.5, flat_.y) * (1.0 - 0.7 * uHall.w));
    #endif
    vec3 seen = shadows(flat_);
    occlusion = mix(occlusion, sqrt(occlusion), 0.35 * uHall.w);

    vec3 light = vec3(0.0);
    vec3 shine = vec3(0.0);
    vec3 all = vec3(0.0);
    // The same light once more, for a plain white film.
    float bare = 0.0;
    float gleam = 0.0;
    float facing = max(dot(n, eye), 0.0);
    float fresnel = gloss + (1.0 - gloss) * pow(1.0 - facing, 5.0) * smoothstep(0.0, 0.03, gloss);
    if (uGlow > 0.001) {
      for (int i = 0; i < 6; i++) {
        vec3 to = uZoneAt[i] - vAt;
        float far = dot(to, to);
        vec3 l = to * inversesqrt(far);
        float leaves = max(-l.z, 0.0);
        float lands = max((dot(n, l) + 0.08) / 1.08, 0.0);
        float lit_ = lands * uZoneArea * leaves / (3.1416 * far + uZoneArea);
        light += uZone[i] * lit_;
        bare += lit_;
        all += uZone[i];
      }
      #ifdef SEATED
        // Light creeping around an edge, which is what draws a seat or a person
        // in front of you against the screen.
        float edge = pow(1.0 - max(dot(flat_, eye), 0.0), 4.0) * max(eye.z, 0.0);
        bare += 6.0 * edge * uZoneArea / (vAt.z * vAt.z * 3.1416 + uZoneArea * 2.0) * (0.25 + 0.75 * max(flat_.y, 0.0)) * 0.5;
        light += all * edge * uZoneArea / (vAt.z * vAt.z * 3.1416 + uZoneArea * 2.0) * (0.25 + 0.75 * max(flat_.y, 0.0)) * 0.5;
      #endif
      // Light that has hit something already: the lit floor and side walls near the
      // screen throw it on, and the back wall sends some to the seats' backs.
      float deep = clamp(vAt.z / uHall.y, 0.0, 1.0);
      float bounced = uBounce * seen.x * (mix(1.0, 0.42, deep) * (0.62 + 0.38 * dot(n, vec3(0.0, -0.5, -0.86))) + 0.34 * max(n.z, 0.0) + 0.2 * max(n.y, 0.0));
      float falls = uSpill * seen.z * 1.35 * (0.35 + 0.65 * seen.x);
      light = (light * falls + all * (0.0009 * seen.x + bounced)) * uGlow;
      bare = (bare * falls + 6.0 * (0.0009 * seen.x + bounced)) * uGlow;
      if (gloss > 0.001) shine += mirrored(vAt, reflect(-eye, n), uRough + uMoving * 0.3) * fresnel * min(uGlow, 1.6) * (0.62 - 0.3 * uMoving) * (1.0 - uLive * uMirror) * seen.z;
      if (gloss > 0.001 && uRays > 0.0) {
        // A mirrored ray either meets the film or it does not.
        vec3 ray = reflect(-eye, n);
        if (ray.z < -0.015) {
          float far = vAt.z / -ray.z;
          vec2 uv = vec2((vAt.x + ray.x * far) / uScreen.x, (vAt.y + ray.y * far - uScreen.z) / uScreen.y) + 0.5;
          float soft = 0.02 + uRough * far / uScreen.y;
          vec2 inside = smoothstep(vec2(-soft), vec2(soft), uv) * smoothstep(vec2(-soft), vec2(soft), 1.0 - uv);
          gleam = inside.x * inside.y / (1.0 + soft * soft * 2.0) * fresnel * min(uGlow, 1.6) * 0.62 * (1.0 - uLive * uMirror) * seen.z;
        }
      }
    }

    vec3 house = vec3(0.0);
    if (uHouse > 0.001) {
      vec3 ray = reflect(-eye, n);
      float sharp = mix(240.0, 14.0, sqrt(uRough));
      for (int i = 0; i < ${LAMPS}; i++) {
        if (uLamp[i].w <= 0.0) continue;
        vec3 to = uLamp[i].xyz - vAt;
        float far = dot(to, to) + 0.05;
        house += uLamp[i].w * max((dot(n, to * inversesqrt(far)) + 0.12) / 1.12, 0.0) / far * seen.x * (0.3 + 0.7 * seen.y);
      }
      if (uDown.w > 0.0) {
        vec2 cell = vec2(vAt.x, vAt.z - uDownEdge.w) / uDown.xy;
        vec2 base = floor(cell);
        for (int i = 0; i < 4; i++) {
          vec2 spot = (base + vec2(mod(float(i), 2.0), floor(float(i) * 0.5))) * uDown.xy + vec2(0.0, uDownEdge.w);
          if (abs(spot.x) > uDownEdge.x || spot.y < uDownEdge.y || spot.y > uDownEdge.z) continue;
          vec3 to = vec3(spot.x, uDown.z, spot.y) - vAt;
          float far = dot(to, to);
          vec3 l = to * inversesqrt(far);
          // Only the four nearest count, so each fades out before the next takes its place.
          vec2 off = 1.0 - min(abs(cell - base - vec2(mod(float(i), 2.0), floor(float(i) * 0.5))), 1.0);
          float cone = smoothstep(0.86, 0.985, l.y) * off.x * off.y * 4.0;
          house += uDown.w * cone * max(dot(n, l), 0.0) / far * seen.y;
          shine += uLampColor * uHouse * uDown.w * cone / far * fresnel * pow(max(dot(ray, l), 0.0), sharp) * sharp * 0.16;
        }
      }
      house = house + uAmbient * (0.7 + 0.5 * n.y) * seen.x * seen.x;
      #ifdef WASHED
        // Narrow beams that climb the wall from small fittings above the seats.
        float run = floor((vAt.z - uWash.y) / uWash.x + 0.5) * uWash.x + uWash.y;
        float foot = clamp((run - uRake.x) / uRake.y, 0.0, uRake.w) * uRake.z + uWash.z;
        float high = vAt.y - foot;
        float wide = 0.16 + max(high, 0.0) * 0.105;
        float beside = (vAt.z - run) / wide;
        float beam = exp(-beside * beside) * smoothstep(-0.06, 0.25, high) * exp(-max(high, 0.0) * 0.17) / (0.35 + wide * 1.6);
        float below = (vAt.z - run) / (0.16 + max(-high, 0.0) * 0.3);
        beam += 0.55 * exp(-below * below) * smoothstep(0.06, -0.2, high) * exp(high * 0.7);
        house += uWash.w * beam * step(0.5, side.x);
      #endif
      house *= uLampColor * uHouse;
    }
    float rim = pow(1.0 - facing, 3.0);
    // Where the film's own light arrives in the window it takes over from the stills.
    float there = 0.0;
    float rays = 0.0;
    float calm = 1.0;
    if (uRays > 0.0) {
      there = reaches(gl_FragCoord.xy);
      rays = uRays * smoothstep(0.01, 0.06, there);
      // In front of the film there is no blur, only the film.
      vec3 past = vAt - cameraPosition;
      if (past.z < -0.001) {
        vec2 hit = vAt.xy - past.xy * (vAt.z / past.z);
        if (abs(hit.x) < uScreen.x * 0.5 && abs(hit.y - uScreen.z) < uScreen.y * 0.5) { there = 1.0; rays = uRays; }
      }
      // The film's mirror image lies below the canvas as well, also behind the chairs that
      // stand in front of the polished floor.
      if (uLive * (1.0 - uMirror) > 0.0 && past.y < -0.001) {
        vec2 on = cameraPosition.xz + past.xz * ((cameraPosition.y - uPolished.y) / -past.y);
        float covers = (1.0 - smoothstep(uPolished.x, uPolished.x + 0.6, abs(on.x))) * step(-0.4, on.y) * (1.0 - smoothstep(uPolished.z, uPolished.z + 2.5, on.y));
        covers *= step(uPolished.y + 0.03, vAt.y);
        // Behind it lies that image and not the blur. It is sharper and stronger in colour
        // than the light in the hall, so less of it comes through.
        vec2 low = vAt.xy - past.xy * (vAt.z / min(past.z, -0.001));
        float imaged = covers * (1.0 - smoothstep(uScreen.x * 0.5 - 0.4, uScreen.x * 0.5 + 0.4, abs(low.x)));
        there = mix(there, 1.0, imaged);
        rays = max(rays, uRays * imaged);
        calm = 1.0 - 0.5 * imaged;
      }
      // Stills know nothing of what is on right now. A black film leaves the hall black.
      light *= 1.0 - uRays;
      shine *= mix(1.0, house.r > 0.0 ? 1.0 : 0.0, rays);
    }
    vec3 lit = light + house;
    vec3 color = tone * lit * (1.0 + rim * uSheen * 3.0) * occlusion + shine * mix(1.0, occlusion, 0.75);
    #ifdef SEATED
      color += vec3(1.0, 0.93, 0.84) * vHot * (0.012 + 0.34 * pow(1.0 - max(dot(flat_, eye), 0.0), 2.2) + 0.1 * max(flat_.y, 0.0)) * (0.35 + 0.65 * vShade);
    #endif
    // Air: far things sink a little into the light that hangs in the hall.
    float air = 1.0 - exp(-length(cameraPosition - vAt) * 0.011);
    color = mix(color, uLampColor * uHouse * 0.012 + all * uGlow * 0.00012 * (1.0 - uRays), air);
    float through = 0.0;
    if (rays > 0.0) {
      float white = dot(tone, vec3(0.4, 0.45, 0.15)) * bare * (1.0 + rim * uSheen * 3.0) * occlusion + gleam * mix(1.0, occlusion, 0.75);
      white += (white > 0.0 ? 0.0007 * uGlow * air : 0.0);
      // The film's light comes in whole steps, and red, green and blue step at different places:
      // on a dark wall those are coloured lines that crawl along with the film. Grain breaks them up.
      float wide = finish(vec3(white)).g;
      wide += (hash(gl_FragCoord.xy + 19.3) + hash(gl_FragCoord.xy + 47.1) - 1.0) * 4.0 / 255.0 * smoothstep(0.0, 0.03, wide);
      through = clamp(wide / max(there, 0.03), 0.0, 0.9) * rays * calm * uFilmFade;
    }
    gl_FragColor = vec4(finish(color) * (1.0 - through), 1.0 - through);
  }
`;

// Draws how high a surface is, for the view from above.
export function heights(shared, { seated = false, person = false } = {}) {
  const defines = {};
  if (seated || person) defines.SEATED = "";
  if (person) defines.PERSON = "";
  return new ShaderMaterial({ defines, side: DoubleSide, vertexShader: VERTEX, fragmentShader: "varying vec3 vAt; void main() { gl_FragColor = vec4(vAt.y, 0.0, 0.0, 1.0); }", uniforms: { uMine: shared.uMine, uHot: shared.uHot } });
}

const pick = (shared, names) => Object.fromEntries(names.map((name) => [name, shared[name]]));

/*
  tone     the colour itself
  map      which made-up material from textures.js, span is the size of a tile in metres
  gloss    how much it mirrors head on, rough how blurred that is
  sheen    velvet and cloth light up along their edges
  spill    how much of the screen's light gets there
*/
export function surface(shared, { tone, map, span = 1, bump = 0.5, gloss = 0, rough = 0.3, sheen = 0, spill = 1, pattern = 0, mark = [1, 1, 1], seated = false, person = false, curtain = false, bothSides = false, mirror = false, floor, wash, rake }) {
  const defines = { PATTERN: pattern };
  if (map) defines.MAPPED = "";
  if (seated || person) defines.SEATED = "";
  if (person) defines.PERSON = "";
  if (curtain) defines.CURTAIN = "";
  if (floor) defines.FLOOR = "";
  if (wash) defines.WASHED = "";
  if (bothSides || curtain) defines.BOTH_SIDES = "";
  const uniforms = {
    ...shared, uTone: { value: new Vector3(...tone) }, uMark: { value: new Vector3(...mark) }, uGloss: { value: gloss }, uRough: { value: rough },
    uSheen: { value: sheen }, uSpill: { value: spill }, uBump: { value: bump }, uSpan: { value: span }, uMirror: { value: mirror ? 1 : 0 },
  };
  if (map) uniforms.uMap = { value: mapOf(map) };
  if (floor) { uniforms.uFloor = { value: floor.texture }; uniforms.uFloorSize = { value: new Vector2(floor.width, floor.depth) }; }
  if (wash) { uniforms.uWash = { value: new Vector4(...wash) }; uniforms.uRake = { value: new Vector4(...rake) }; }
  return new ShaderMaterial({ defines, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: bothSides || curtain ? DoubleSide : FrontSide, uniforms });
}

// Lamps, light strips and step lights: they only shine, nothing lights them.
export function emitter(shared, { color, level = 1, always = 0 }) {
  return new ShaderMaterial({
    vertexShader: "void main() { vec4 at = vec4(position, 1.0);\n#ifdef USE_INSTANCING\nat = instanceMatrix * at;\n#endif\ngl_Position = projectionMatrix * modelViewMatrix * at; }",
    fragmentShader: `${FINISH} uniform vec3 uTone; uniform float uHouse; uniform float uAlways; void main() { gl_FragColor = vec4(finish(uTone * max(uHouse, uAlways)), 1.0); }`,
    uniforms: { ...pick(shared, ["uHouse", "uPresence", "uTime"]), uTone: { value: new Vector3(...color).multiplyScalar(level) }, uAlways: { value: always } },
  });
}

// Something printed: row letters on the floor, the exit signs.
export function print(shared, { texture, level = 1, always = 0, cut = false }) {
  return new ShaderMaterial({
    transparent: cut,
    depthWrite: !cut,
    polygonOffset: cut, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `${FINISH} uniform sampler2D uPrint; uniform float uHouse; uniform float uLevel; uniform float uAlways; varying vec2 vUv;
      void main() { vec4 ink = texture2D(uPrint, vUv); gl_FragColor = vec4(finish(ink.rgb * ink.rgb * uLevel * max(uHouse, uAlways)), ${cut ? "ink.a" : "1.0"}); }`,
    uniforms: { ...pick(shared, ["uHouse", "uPresence", "uTime"]), uPrint: { value: texture }, uLevel: { value: level }, uAlways: { value: always } },
  });
}

// Leaves the canvas see-through, so the film's frame below shows. Whatever
// stands in front of it is drawn afterwards and covers the film for real.
export const opening = () => new ShaderMaterial({
  vertexShader: "void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: "void main() { gl_FragColor = vec4(0.0); }",
  blending: NoBlending,
});

// The picture drawn on the screen itself, for the small preview of a seat.
export const pictured = (shared) => new ShaderMaterial({
  vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: `${PICTURE} varying vec2 vUv; void main() { gl_FragColor = vec4(sqrt(min(mix(pow(textureLod(uPicture, vUv, 0.0).rgb, vec3(2.0)), pow(textureLod(uPictureNext, vUv, 0.0).rgb, vec3(2.0)), uPictureMix), 1.0)), 1.0); }`,
  uniforms: pick(shared, ["uPicture", "uPictureNext", "uPictureMix", "uPictureGain", "uScreen"]),
});

// Adds light without touching how see-through the canvas is.
const additive = {
  transparent: true, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation,
  blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
};

export function halo(shared, { color, size, always = 0 }) {
  return new ShaderMaterial({
    ...additive,
    vertexShader: "uniform float uSize; uniform float uPixels; void main() { vec4 at = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * at; gl_PointSize = min(uSize * uPixels * projectionMatrix[1][1] / -at.z, 900.0); }",
    fragmentShader: `uniform vec3 uTone; uniform float uHouse; uniform float uAlways; uniform float uPresence;
      void main() { float r = length(gl_PointCoord - 0.5) * 2.0; float fall = pow(max(1.0 - r, 0.0), 3.0); gl_FragColor = vec4(uTone * fall * max(uHouse, uAlways) * uPresence, 0.0); }`,
    uniforms: { ...pick(shared, ["uHouse", "uPresence"]), uTone: { value: new Vector3(...color) }, uSize: { value: size }, uPixels: shared.uPixels, uAlways: { value: always } },
  });
}

// Hidden light running along a wall or ceiling, brightest at its source.
export function wash(shared, { color, always = 0 }) {
  return new ShaderMaterial({
    ...additive,
    side: DoubleSide,
    vertexShader: "attribute float shade; varying float vShade; void main() { vShade = shade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `${FINISH} uniform vec3 uTone; uniform float uHouse; uniform float uAlways; varying float vShade;
      void main() { float fall = pow(clamp(vShade, 0.0, 1.0), 2.6); vec3 light = uTone * fall * max(uHouse, uAlways); gl_FragColor = vec4(uPresence > 0.001 ? max(light * uPresence + (hash(gl_FragCoord.xy) - 0.5) * 2.4 / 255.0 * step(0.002, light.r), 0.0) : vec3(0.0), 0.0); }`,
    uniforms: { ...pick(shared, ["uHouse", "uPresence", "uTime"]), uTone: { value: new Vector3(...color) }, uAlways: { value: always } },
  });
}

// Light a sign throws on the wall behind it, painted as a soft picture.
export function aura(shared, { texture, color, always = 0 }) {
  return new ShaderMaterial({
    ...additive,
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `${FINISH} uniform sampler2D uPrint; uniform vec3 uTone; uniform float uHouse; uniform float uAlways; varying vec2 vUv;
      void main() { float soft = texture2D(uPrint, vUv).r; vec3 light = uTone * soft * soft * max(uHouse, uAlways) * uPresence; gl_FragColor = vec4(max(light + (hash(gl_FragCoord.xy) - 0.5) * 2.0 / 255.0 * step(0.002, light.r), 0.0), 0.0); }`,
    uniforms: { ...pick(shared, ["uHouse", "uPresence", "uTime"]), uPrint: { value: texture }, uTone: { value: new Vector3(...color) }, uAlways: { value: always } },
  });
}

// The bloom around a bright screen: light caught by the air just in front of the wall.
export function bloom(shared) {
  return new ShaderMaterial({
    ...additive,
    vertexShader: "varying vec2 vAt; void main() { vec4 at = modelMatrix * vec4(position, 1.0); vAt = at.xy; gl_Position = projectionMatrix * viewMatrix * at; }",
    fragmentShader: `${FINISH} ${PICTURE} uniform float uGlow; uniform float uLive; uniform float uRays; varying vec2 vAt;
      void main() {
        vec2 p = vec2(vAt.x, vAt.y - uScreen.z);
        vec2 beyond = max(abs(p) - uScreen.xy * 0.5, 0.0);
        float far = length(beyond) / uScreen.y;
        if (far <= 0.0) discard;
        float fall = 0.16 * exp(-far * 18.0) + 0.09 * exp(-far * 4.5);
        vec3 tint = picture(clamp(p / uScreen.xy + 0.5, 0.04, 0.96), 5.2);
        vec3 light = tint * fall * min(uGlow, 2.0) * 0.5 * (1.0 - 0.7 * uLive) * (1.0 - uRays);
        gl_FragColor = vec4(max(light * uPresence + (hash(gl_FragCoord.xy) - 0.5) * 1.6 / 255.0 * step(0.0015, max(light.r, max(light.g, light.b))), 0.0), 0.0);
      }`,
    uniforms: pick(shared, ["uGlow", "uLive", "uRays", "uPresence", "uTime", "uPicture", "uPictureNext", "uPictureMix", "uPictureGain", "uScreen"]),
  });
}

// Makes the canvas a little see-through and leaves its colours alone, so what
// the browser draws underneath is added like light.
const seeThrough = {
  transparent: true, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation,
  blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneMinusSrcAlphaFactor,
};

// The polished floor: a plain mirror of the moving film, stronger at a flat angle.
export function mirror(shared, deep) {
  return new ShaderMaterial({
    ...seeThrough,
    vertexShader: "varying vec3 vAt; void main() { vec4 at = modelMatrix * vec4(position, 1.0); vAt = at.xyz; gl_Position = projectionMatrix * viewMatrix * at; }",
    fragmentShader: `uniform float uLive; uniform float uPresence; uniform vec3 uScreen; uniform float uDeep; varying vec3 vAt;
      void main() {
        float facing = max(normalize(cameraPosition - vAt).y, 0.0);
        float shine = 0.24 + 0.74 * pow(1.0 - facing, 2.6);
        // Only where a real ray would meet the film, and softer at its edges.
        vec3 ray = reflect(normalize(vAt - cameraPosition), vec3(0.0, 1.0, 0.0));
        float side = abs(vAt.x + ray.x * vAt.z / max(-ray.z, 0.02)) / (uScreen.x * 0.5);
        float soft = 0.05 + vAt.z * 0.035;
        shine *= 1.0 - smoothstep(1.0 - soft * 2.0, 1.0, side);
        shine *= 1.0 - smoothstep(0.62, 1.0, vAt.z / uDeep);
        gl_FragColor = vec4(0.0, 0.0, 0.0, shine * uLive * uPresence);
      }`,
    uniforms: { ...pick(shared, ["uLive", "uPresence", "uScreen"]), uDeep: { value: deep } },
  });
}

// The wall around the screen, lit by the edge of the moving film.
export function spillOver(shared) {
  return new ShaderMaterial({
    ...seeThrough,
    vertexShader: "varying vec3 vAt; void main() { vec4 at = modelMatrix * vec4(position, 1.0); vAt = at.xyz; gl_Position = projectionMatrix * viewMatrix * at; }",
    fragmentShader: `uniform float uLive; uniform float uPresence; uniform vec3 uScreen; varying vec3 vAt;
      void main() {
        // This sheet hangs a little in front of the wall, so follow the eye's ray on to the wall
        // itself. Otherwise a hair of unlit wall shows along the picture's edge.
        vec3 ray = vAt - cameraPosition;
        vec2 hit = vAt.xy - ray.xy * (vAt.z / min(ray.z, -0.0001));
        vec2 beyond = max(abs(vec2(hit.x, hit.y - uScreen.z)) - uScreen.xy * 0.5, 0.0);
        float far = length(beyond) / uScreen.y;
        if (far <= 0.0) discard;
        gl_FragColor = vec4(0.0, 0.0, 0.0, (0.09 * exp(-far * 18.0) + 0.05 * exp(-far * 6.0)) * uLive * uPresence);
      }`,
    uniforms: pick(shared, ["uLive", "uPresence", "uScreen"]),
  });
}

// Dust that drifts through the projector's light.
export function dust(shared) {
  return new ShaderMaterial({
    ...additive,
    vertexShader: `uniform float uPixels; uniform float uTime; varying float vLit;
      void main() {
        vec3 at = position; float own = fract(position.x * 7.13 + position.y * 3.7);
        at += vec3(sin(uTime * 0.13 + own * 40.0), sin(uTime * 0.09 + own * 70.0) * 0.8, sin(uTime * 0.11 + own * 25.0)) * 0.55;
        vec4 seen = modelViewMatrix * vec4(at, 1.0); gl_Position = projectionMatrix * seen;
        vLit = (0.35 + 0.65 * sin(uTime * (0.3 + own * 0.5) + own * 50.0) * 0.5 + 0.3) * smoothstep(0.8, 3.0, -seen.z);
        gl_PointSize = clamp((0.012 + 0.016 * own) * uPixels * projectionMatrix[1][1] / -seen.z, 1.2, 7.0);
      }`,
    fragmentShader: `uniform vec3 uZone[6]; uniform float uGlow; uniform float uPresence; varying float vLit;
      void main() { float r = length(gl_PointCoord - 0.5) * 2.0; vec3 tint = (uZone[0] + uZone[1] + uZone[2]) / 3.0 + 0.25; gl_FragColor = vec4(tint * pow(max(1.0 - r, 0.0), 1.6) * max(vLit, 0.0) * min(uGlow, 3.0) * 0.07 * uPresence, 0.0); }`,
    uniforms: { ...pick(shared, ["uZone", "uGlow", "uPresence", "uTime"]), uPixels: shared.uPixels },
  });
}

// The light from the projector, visible only where there is dust to catch it.
export function beam(shared, strength = 1) {
  return new ShaderMaterial({
    ...additive,
    side: DoubleSide,
    vertexShader: "attribute float along; attribute float edge; uniform vec3 uScreen; varying float vAlong; varying float vEdge; varying vec3 vAt; void main() { vAlong = along; vEdge = edge; vAt = position; if (along > 0.5) vAt.xy = vec2(sign(position.x) * uScreen.x * 0.5, uScreen.z + sign(position.y - uScreen.z) * uScreen.y * 0.5); gl_Position = projectionMatrix * modelViewMatrix * vec4(vAt, 1.0); }",
    fragmentShader: `uniform vec3 uZone[6]; uniform float uGlow; uniform float uRays; uniform float uPresence; uniform float uTime; varying float vAlong; varying float vEdge; varying vec3 vAt;
      void main() {
        vec3 tint = (uZone[0] + uZone[1] + uZone[2] + uZone[3] + uZone[4] + uZone[5]) / 6.0;
        float smoke = 0.7 + 0.3 * sin(vAt.x * 1.3 + uTime * 0.21 + sin(vAt.z * 0.6 - uTime * 0.13) * 2.0);
        float fade = pow(1.0 - vAlong, 2.4) * smoothstep(0.0, 0.03, vAlong);
        fade *= smoothstep(2.0, 15.0, distance(cameraPosition, vAt)); // Nothing hard-edged when you fly through it.
        float off = vEdge / max(vAlong, 0.001);
        fade *= (1.0 - off * off) * 1.4; // Light in dust has no corners.
        gl_FragColor = vec4(tint * fade * smoke * uGlow * uPresence * ${(0.035 * strength).toFixed(4)} * (1.0 - uRays), 0.0);
      }`,
    uniforms: pick(shared, ["uZone", "uGlow", "uRays", "uPresence", "uTime", "uScreen"]),
  });
}

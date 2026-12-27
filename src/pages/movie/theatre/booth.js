import { CanvasTexture, CatmullRomCurve3, CylinderGeometry, DoubleSide, Group, LinearFilter, LinearMipmapLinearFilter, ShaderMaterial, TorusGeometry, TubeGeometry, Vector3, Vector4 } from "three";
import { buildDesk } from "@/pages/movie/theatre/desk";
import { font } from "@/pages/movie/theatre/marks";
import { cushion, instances, Parts, place, plain, Prints, seeded, shaded } from "@/pages/movie/theatre/parts";
import { boothOf } from "@/pages/movie/theatre/rooms";
import { FINISH } from "@/pages/movie/theatre/surfaces";

/*
  The projection booth behind the back wall of every hall. You fly in through its window,
  or press B. In front of the window stands the desk with the real keys (desk.js). Next to
  it the machines, always a pair. IMAX has the big cream coloured ones, whose film lies flat
  and runs round a disc under an open lid, fed from towers of platters as wide as a person.
  Vilnia and Noir have what most cinemas run today: a digital projector on a cabinet, and
  racks with the servers and amplifiers. Palace still shows 35 mm film from upright reels.
  Whatever turns, turns while something runs. The room has lamps of its own, lower while the hall is dark, and the
  light of the film falls in through the window. From the hall it is only a faint glow.
*/
// Printed marks ("map") are flat and carry neither a normal nor a shade of their own.
function paint(shared, lamps, window, tone, { gloss = 0, glow = 0, bothSides = false, map = null, tiles = 0, ribs = 0, under = null } = {}) {
  return new ShaderMaterial({
    side: bothSides ? DoubleSide : 0,
    vertexShader: `attribute float shade; varying vec3 vAt; varying vec3 vFace; varying float vShade; varying vec2 vUv;
      void main() { mat4 all = modelMatrix;
        #ifdef USE_INSTANCING
          all = all * instanceMatrix;
        #endif
        vec4 at = all * vec4(position, 1.0); vAt = at.xyz; vFace = mat3(all) * normal; vShade = shade; vUv = uv; gl_Position = projectionMatrix * viewMatrix * at; }`,
    fragmentShader: `${FINISH} uniform vec3 uTone; uniform vec3 uLamps[4]; uniform vec4 uWindow; uniform vec3 uZone[6]; uniform float uGlow; uniform float uHouse; uniform float uGloss; uniform float uShine; uniform float uBooth; varying vec3 vAt; varying vec3 vFace; varying float vShade; varying vec2 vUv;
      ${map ? "uniform sampler2D uMap;" : ""} ${under ? `uniform vec4 uUnder[${under.length}];` : ""}
      void main() {
        vec3 face = ${map ? "normalize(cross(dFdx(vAt), dFdy(vAt)))" : "normalize(vFace)"}; vec3 eye = normalize(cameraPosition - vAt); if (dot(face, eye) < 0.0) face = -face;
        ${map ? "float ink = texture2D(uMap, vUv).a;" : ""}
        float work = 0.62 + 0.38 * smoothstep(0.0, 0.5, uHouse);
        float light = 0.2 + 0.1 * face.y; float shine = 0.0;
        for (int i = 0; i < 4; i++) { vec3 to = uLamps[i] - vAt; float far = dot(to, to); vec3 way = to / sqrt(far);
          light += max(dot(face, way) * 0.85 + 0.15, 0.0) * 4.2 / (1.0 + far * 0.55); shine += pow(max(dot(face, normalize(way + eye)), 0.0), 46.0) * 2.4 / (1.0 + far * 0.6); }
        vec3 tone = uTone;
        ${tiles ? `vec2 cell = abs(fract(vAt.xz / ${tiles.toFixed(2)}) - 0.5); tone *= 0.72 + 0.28 * smoothstep(0.0, 0.02, 0.5 - max(cell.x, cell.y)); tone *= 0.94 + 0.12 * hash(floor(vAt.xz / ${tiles.toFixed(2)}));` : ""}
        ${under ? `for (int i = 0; i < ${under.length}; i++) { float off = length(max(abs(vAt.xz - uUnder[i].xy) - uUnder[i].zw, 0.0)); tone *= mix(0.16, 1.0, smoothstep(-0.05, 0.85, off)); }` : ""}
        ${ribs ? `tone *= 0.4 + 0.6 * smoothstep(-0.5, 0.6, sin((vAt.x + vAt.y + vAt.z) * ${ribs.toFixed(1)}));` : ""}
        // The film's own light, through the window.
        vec3 film = (uZone[0] + uZone[1] + uZone[2] + uZone[3] + uZone[4] + uZone[5]) / 6.0 * uGlow;
        vec3 out_ = vec3(clamp(vAt.x, -uWindow.w, uWindow.w), clamp(vAt.y, uWindow.y - 1.2, uWindow.y + 1.2), uWindow.z) - vAt; float off = dot(out_, out_);
        vec3 spill = film * max(dot(face, out_ / sqrt(off + 0.01)), 0.0) / (1.0 + off * 0.22) * 0.5;
        gl_FragColor = vec4(finish((tone * (light * work * vec3(1.0, 0.91, 0.8) + spill) * ${map ? "1.0" : "vShade"} + shine * uGloss * work * vec3(1.0, 0.93, 0.84) + uTone * uShine) * uBooth), ${map ? "ink" : "1.0"}); }`,
    ...(map ? { transparent: true, depthWrite: false } : null),
    uniforms: { uPresence: shared.uPresence, uTime: shared.uTime, uBooth: shared.uBooth, uZone: shared.uZone, uGlow: shared.uGlow, uHouse: shared.uHouse, uWindow: { value: window }, uTone: { value: new Vector3(...tone) }, uLamps: { value: lamps }, uGloss: { value: gloss }, uShine: { value: glow }, ...(map ? { uMap: { value: map } } : null), ...(under ? { uUnder: { value: under } } : null) },
  });
}

const tube = (points, radius, steps = 60, sides = 14) => { const shape = new TubeGeometry(new CatmullRomCurve3(points.map((point) => new Vector3(...point))), steps, radius, sides); return plain(shape); };
const round = (radius, length, x, y, z, axis = "y", sides = 40, end = radius) => { const shape = plain(new CylinderGeometry(end, radius, length, sides)); if (axis === "z") shape.rotateX(Math.PI / 2); if (axis === "x") shape.rotateZ(Math.PI / 2); return shape.translate(x, y, z); };

function drawn(width, height, draw) {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  draw(canvas.getContext("2d"));
  const texture = new CanvasTexture(canvas);
  texture.minFilter = LinearMipmapLinearFilter; texture.magFilter = LinearFilter; texture.generateMipmaps = true; texture.anisotropy = 8;
  return texture;
}
// The letters on the side of the machine, only their outline.
const letters = (text) => drawn(1024, 320, (ctx) => { ctx.font = font(270, 800); ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineWidth = 13; ctx.lineJoin = "round"; ctx.strokeText(text, 512, 170); });
// The small screen on a digital projector says what it lights: this hall and its screen.
const facts = (room) => drawn(768, 480, (ctx) => {
  const { width, height } = room.screen;
  ctx.textBaseline = "middle"; ctx.fillStyle = "#fff";
  ctx.font = font(96, 700); ctx.fillText(room.name, 56, 96);
  [["Screen", `${width.toFixed(1)} x ${height.toFixed(1)} m`], ["Shape", `${room.aspect.toFixed(2)}:1`], ["Picture", "4K laser"]].forEach(([name, value], i) => {
    const y = 220 + i * 90;
    ctx.globalAlpha = 0.5; ctx.font = font(50, 500); ctx.textAlign = "left"; ctx.fillText(name, 56, y);
    ctx.globalAlpha = 1; ctx.font = font(50, 600); ctx.textAlign = "right"; ctx.fillText(value, 712, y);
  });
});

export function buildBooth(room, shared, fine) {
  const { near, far, half, floor, top, high, open, kind, imax, machines, towers, sides, desk: table } = boothOf(room);
  const group = new Group();
  const inner = near + 0.32;
  const lamps = [new Vector3(-half * 0.42, top - 0.35, near + 2.4), new Vector3(half * 0.42, top - 0.35, near + 2.4), new Vector3(-half * 0.45, top - 0.35, near + (far - near) * 0.68), new Vector3(half * 0.45, top - 0.35, near + (far - near) * 0.68)];
  const coat = (tone, more) => paint(shared, lamps, { x: 0, y: high, z: near, w: open.half }, tone, more);
  const dark = coat([0.05, 0.05, 0.052], { gloss: 0.3 });
  const steel = coat([0.2, 0.2, 0.21], { gloss: 0.9 });
  const black = coat([0.018, 0.018, 0.019], { gloss: 0.5 });
  const digital = kind === "digital";
  // Vilnia's projectors are white, Noir's dark like the hall.
  const cream = coat(digital ? (room.id === "noir" ? [0.03, 0.03, 0.032] : [0.4, 0.4, 0.4]) : [0.36, 0.335, 0.28], { gloss: digital ? 0.55 : 0.35 });
  const orange = coat([0.62, 0.17, 0.03], { gloss: 0.4 });
  const glowing = coat([1, 0.9, 0.76], { glow: 2.4 });

  // Where something stands the floor is dark.
  const under = [...machines.map((x) => new Vector4(x, near + (imax ? 2.5 : 1.95), 0.35, imax ? 1.1 : 0.7)), ...towers.map(([x, z]) => new Vector4(x, z + 0.1, 0.6, 0.7)), ...sides.map(([x, z, , deep]) => new Vector4(x, z, 0.3, deep - 0.45)), new Vector4(0, table.z, 1.15, 0.2), new Vector4(-2, table.z + 0.65, 0.4, 0.2), new Vector4(2, table.z + 0.65, 0.4, 0.2), new Vector4(0, far, half, 0.35)];
  /* The room. */
  const { half: w, low, high: up } = open;
  const walls = new Parts()
    .quad([-half, floor, far], [-half, top, far], [half, top, far], [half, floor, far], [0.45, 0.85, 0.85, 0.45])
    .quad([-half, floor, inner], [-half, top, inner], [-half, top, far], [-half, floor, far], [0.45, 0.85, 0.85, 0.45])
    .quad([half, floor, far], [half, top, far], [half, top, inner], [half, floor, inner], [0.45, 0.85, 0.85, 0.45])
    .quad([-half, floor, inner], [half, floor, inner], [half, low, inner], [-half, low, inner], [0.4, 0.4, 0.8, 0.8])
    .quad([-half, up, inner], [half, up, inner], [half, top, inner], [-half, top, inner], 0.8)
    .quad([-half, low, inner], [-w, low, inner], [-w, up, inner], [-half, up, inner], 0.8)
    .quad([w, low, inner], [half, low, inner], [half, up, inner], [w, up, inner], 0.8);
  group.add(walls.mesh(coat([0.06, 0.059, 0.057], { bothSides: true })));
  group.add(new Parts().quad([-half, floor, far], [half, floor, far], [half, floor, inner], [-half, floor, inner], 0.8).mesh(coat([0.05, 0.05, 0.051], { bothSides: true, gloss: 0.16, tiles: 0.6, under })));
  group.add(new Parts().quad([-half, top, inner], [half, top, inner], [half, top, far], [-half, top, far], 0.6).mesh(coat([0.03, 0.03, 0.031], { bothSides: true })));
  // Soft panels on the walls keep the noise of the machines in here.
  const soft = new Parts();
  const tall = top - floor - 0.5;
  for (let z = inner + 0.9; z < far - 0.5; z += 1.3) for (const side of [-1, 1]) soft.box(0.07, tall, 1.2, side * (half - 0.036), floor + 0.25 + tall / 2, z, { round: 0.025, segments: 2, shade: 0.9 });
  group.add(soft.mesh(coat([0.045, 0.044, 0.043])));

  // The window's own frame, through the wall into the hall.
  const deep = inner - near + 0.12;
  const at = (near - 0.06 + inner + 0.06) / 2;
  group.add(new Parts()
    .box(w * 2 + 0.16, 0.08, deep, 0, low - 0.04, at).box(w * 2 + 0.16, 0.08, deep, 0, up + 0.04, at)
    .box(0.08, up - low, deep, -w - 0.04, (low + up) / 2, at).box(0.08, up - low, deep, w + 0.04, (low + up) / 2, at).mesh(black));

  /* The machines. Each looks through the window at the middle of the screen. */
  const [pale, metal, dull, hose, ducts, dots, glass, film] = Array.from({ length: 8 }, () => new Parts());
  const [signs, screens, panes] = [new Prints(), new Prints(), new Parts()];
  const turning = [];
  // A flat ribbon of film along a path, standing on its edge.
  const ribbon = (points, wide = 0.07) => { const path = new CatmullRomCurve3(points.map((point) => new Vector3(...point)), false, "catmullrom", 0.12).getPoints(points.length * 7); for (let i = 1; i < path.length; i += 1) { const [a, b] = [path[i - 1], path[i]]; film.quad([a.x, a.y, a.z], [b.x, b.y, b.z], [b.x, b.y + wide, b.z], [a.x, a.y + wide, a.z]); } };
  const disc = (x, y, z, radius, { wound = 0.8, thick = 0.075 } = {}) => {
    const reel = new Group();
    const rims = new Parts().add(plain(new CylinderGeometry(radius, radius, 0.022, 72))).add(plain(new TorusGeometry(radius, 0.017, 8, 72).rotateX(Math.PI / 2)));
    // The film lies on it as a flat black ring, with a few bright lines where turns end.
    const film_ = new Parts().add(plain(new CylinderGeometry(radius * wound, radius * wound, thick, 72)).translate(0, thick / 2 + 0.012, 0));
    const hub = new Parts().add(plain(new CylinderGeometry(radius * 0.2, radius * 0.2, thick + 0.03, 36)).translate(0, thick / 2 + 0.014, 0));
    for (let i = 0; i < 6; i += 1) hub.box(radius * 0.3, 0.012, 0.03, 0, thick + 0.032, 0, { turn: (i * Math.PI) / 6 });
    for (const [from, turn] of [[0.45, 0.3], [0.62, 2.2], [0.74, 4]]) hub.add(plain(new TorusGeometry(radius * wound * from * 1.2, 0.0016, 4, 60, 2.4)).rotateX(Math.PI / 2).rotateY(turn).translate(0, thick + 0.0125, 0));
    reel.add(rims.mesh(steel), film_.mesh(black), hub.mesh(steel));
    reel.position.set(x, y, z);
    group.add(reel);
    turning.push({ reel, speed: 0.6 / radius });
  };
  // An upright reel, its open side with the spokes turned to "side" (1 is right).
  const upright = (x, y, z, radius, side, wound, runs = true) => {
    const [reel, holder] = [new Group(), new Group()];
    const flange = new Parts();
    for (const h of [-0.026, 0.026]) flange.add(plain(new TorusGeometry(radius, 0.011, 8, 64)).rotateX(Math.PI / 2).translate(0, h, 0));
    flange.add(plain(new CylinderGeometry(radius * 0.99, radius * 0.99, 0.004, 64)).translate(0, -0.026, 0)).add(plain(new CylinderGeometry(radius * 0.24, radius * 0.24, 0.06, 36)));
    for (let i = 0; i < 5; i += 1) { const angle = (i / 5) * Math.PI * 2; flange.box(radius * 0.8, 0.007, 0.045, Math.cos(angle) * radius * 0.6, 0.027, -Math.sin(angle) * radius * 0.6, { turn: angle }); }
    reel.add(flange.mesh(steel), new Parts().add(plain(new CylinderGeometry(radius * wound, radius * wound, 0.042, 64))).mesh(black));
    holder.add(reel); holder.rotation.z = (-side * Math.PI) / 2; holder.position.set(x, y, z);
    group.add(holder);
    if (runs) turning.push({ reel, speed: 0.34 / radius });
  };

  for (const x of machines) {
    const side = x < 0 ? 1 : -1; // Towards the desk.
    if (imax) {
      const z = near + 2.35;
      // A trough, wide at the top, standing on two short legs.
      const trough = cushion(1.36, 1.12, 2.3, { cuts: [10, 8, 14], round: 0.1, press: (point) => { const rise = (point.y + 0.56) / 1.12; point.x *= 0.66 + 0.34 * rise ** 0.8; point.z *= 0.76 + 0.24 * rise ** 0.7; if (point.z < 0) point.x *= 1 - 0.16 * (-point.z / 1.15) ** 3; } });
      pale.add(trough.translate(x, high - 0.75, z), (px, py) => 0.55 + 0.45 * Math.max(0, Math.min(1, (py - floor) / 1.2)));
      for (const [lx, lz] of [[-0.32, -0.5], [0.32, -0.5], [-0.32, 0.55], [0.32, 0.55]]) pale.add(round(0.075, 0.62, x + lx, floor + 0.31, z + lz, "y", 20), 0.6);
      for (const lz of [-0.5, 0.55]) dull.box(0.92, 0.06, 0.2, x, floor + 0.03, z + lz, { round: 0.02 });
      // Signs on both sides, tilted like the sides are.
      for (const way of [-1, 1]) {
        const edge = (rise) => x + way * (0.68 * (0.66 + 0.34 * rise ** 0.8) + 0.006);
        const [lower, upper] = [0.42, 0.78];
        const [a, b] = [z + way * 0.62, z - way * 0.62];
        signs.quad([edge(lower), high - 1.31 + 1.12 * lower, a], [edge(lower), high - 1.31 + 1.12 * lower, b], [edge(upper), high - 1.31 + 1.12 * upper, b], [edge(upper), high - 1.31 + 1.12 * upper, a]);
      }
      // The deck: a black ring where the film runs round, a pale dome in it, and the lid up.
      dull.add(round(0.8, 0.13, x, high - 0.13, z - 0.1, "y", 64)).add(round(0.74, 0.05, x, high - 0.04, z - 0.1, "y", 64));
      metal.add(plain(new TorusGeometry(0.8, 0.014, 8, 64)).rotateX(Math.PI / 2).translate(x, high - 0.066, z - 0.1));
      pale.add(round(0.6, 0.13, x, high + 0.045, z - 0.1, "y", 56, 0.4)).add(round(0.13, 0.05, x, high + 0.13, z - 0.1, "y", 28));
      for (let i = 0; i < 16; i += 1) { const angle = (i / 16) * Math.PI * 2; metal.add(round(0.016, 0.07, x + Math.cos(angle) * 0.7, high + 0.01, z - 0.1 + Math.sin(angle) * 0.7, "y", 10)); }
      const lid = new Parts().add(plain(new CylinderGeometry(0.84, 0.8, 0.11, 64, 1)).translate(0, 0.055, -0.82)).geometry().rotateX(0.98).translate(x, high + 0.02, z + 0.74);
      dull.add(lid);
      for (const s of [-1, 1]) metal.add(tube([[x + s * 0.5, high, z + 0.35], [x + s * 0.5, high + 0.42, z + 0.42]], 0.014, 4, 8));
      // The lens, thick as a leg, right at the glass.
      dull.add(round(0.27, 0.34, x, high, z - 1.02, "z", 48, 0.31)).add(round(0.21, 0.62, x, high, z - 1.45, "z", 48));
      for (const lz of [-1.24, -1.42, -1.6]) metal.add(round(0.222, 0.018, x, high, z + lz, "z", 48));
      metal.add(round(0.235, 0.07, x, high, z - 1.74, "z", 48));
      glass.add(round(0.17, 0.012, x, high, z - 1.782, "z", 40));
      // The lamp behind it, 15 kilowatts, cooled through thick black pipes from the ceiling.
      pale.box(0.96, 0.86, 0.72, x, high - 0.42, z + 1.44, { round: 0.06, segments: 4 });
      dull.box(0.62, 0.36, 0.02, x, high - 0.4, z + 1.806, { round: 0.008 });
      for (let i = 0; i < 6; i += 1) metal.box(0.54, 0.012, 0.016, x, high - 0.54 + i * 0.055, z + 1.82);
      for (const s of [-1, 1]) ducts.add(tube([[x + s * 0.24, high - 0.02, z + 1.45], [x + s * 0.24, high + 0.5, z + 1.47], [x + s * 0.3, high + 1.5, z + 1.75], [x + s * 0.26, top - 0.25, z + 2.05], [x + s * 0.26, top + 0.05, z + 2.05]], 0.15, 90, 22));
      metal.box(1.2, 0.05, 0.7, x, top - 0.03, z + 2.05, { round: 0.015 });
      // Its own small panel on the side of the desk, and the curly hose.
      dull.box(0.03, 0.34, 0.56, x + side * 0.7, high - 0.27, z + 0.85, { round: 0.012, turn: 0 });
      for (let i = 0; i < 8; i += 1) dots.box(0.012, 0.026, 0.04, x + side * 0.719, high - 0.18 - Math.floor(i / 4) * 0.09, z + 0.68 + (i % 4) * 0.095, { round: 0.004 });
      const coil = Array.from({ length: 150 }, (_, i) => { const t = i / 149; return [x + side * (0.8 + 0.045 * Math.cos(t * 82)), high - 0.5 - 0.62 * t + 0.045 * Math.sin(t * 82) * 0.4, z + 1.22 + 0.045 * Math.sin(t * 82) + 0.12 * Math.sin(t * 3.1)]; });
      hose.add(tube(coil, 0.011, 420, 7));
      // Film in from one platter, round the disc, and back to another.
      const [tx, tz] = towers[machines.indexOf(x)];
      const out = Math.sign(tx - x);
      ribbon([[tx - out * 0.2, floor + 1.5, tz - 1.15], [tx - out * 0.4, floor + 1.72, tz - 1.7], [x + out * 0.95, high - 0.08, z + 0.9], [x + out * 0.84, high - 0.08, z - 0.05]]);
      ribbon([[x + out * 0.74, high - 0.08, z - 0.42], [x + out * 1.05, high - 0.08, z + 0.5], [tx - out * 0.05, floor + 1.0, tz - 1.75], [tx + out * 0.2, floor + 0.86, tz - 1.15]]);
      for (const [rx, ry, rz] of [[tx - out * 0.4, floor + 1.75, tz - 1.7], [x + out * 0.97, high - 0.05, z + 0.92], [tx - out * 0.05, floor + 1.03, tz - 1.75]]) metal.add(round(0.05, 0.13, rx, ry, rz, "y", 22)).add(round(0.012, ry - floor, rx, (ry + floor) / 2, rz, "y", 10));
    } else if (digital) {
      const z = near + 1.8;
      // A steel cabinet on feet, with the power for the lasers in it.
      dull.box(0.84, 1.24, 1.2, x, floor + 0.72, z + 0.06, { round: 0.025, segments: 2 });
      for (const [fx, fz] of [[-0.33, -0.44], [0.33, -0.44], [-0.33, 0.56], [0.33, 0.56]]) metal.add(round(0.045, 0.1, x + fx, floor + 0.05, z + fz, "y", 18));
      metal.box(0.94, 0.045, 1.34, x, floor + 1.385, z + 0.04, { round: 0.012 });
      for (const s of [-1, 1]) {
        for (let i = 0; i < 9; i += 1) ducts.box(0.008, 0.018, 0.84, x + s * 0.422, floor + 0.3 + i * 0.045, z + 0.06);
        metal.box(0.012, 0.2, 0.024, x + s * 0.427, floor + 1.0, z - 0.36, { round: 0.005 });
      }
      // The projector itself: a smooth block, a dark face, a seam where the lid lifts off.
      pale.box(0.95, 0.64, 1.56, x, high + 0.0, z, { round: 0.075, segments: 6 });
      dull.box(0.8, 0.5, 0.03, x, high, z - 0.775, { round: 0.012 });
      ducts.box(0.966, 0.009, 1.42, x, high + 0.15, z);
      for (const s of [-1, 1]) {
        for (let i = 0; i < 8; i += 1) dull.box(0.012, 0.016, 0.42, x + s * 0.473, high - 0.2 + i * 0.038, z + 0.44);
        const edge = x + s * 0.4775;
        signs.quad([edge, high - 0.19, z - 0.26 + s * 0.4], [edge, high - 0.19, z - 0.26 - s * 0.4], [edge, high + 0.06, z - 0.26 - s * 0.4], [edge, high + 0.06, z - 0.26 + s * 0.4]);
        // A thin line of light says that it is on.
        glass.box(0.004, 0.012, 0.5, x + s * 0.476, high + 0.215, z - 0.4);
      }
      // The lens, on rings that turn for zoom and focus.
      metal.add(round(0.2, 0.05, x, high, z - 0.8, "z", 56));
      dull.add(round(0.17, 0.26, x, high, z - 0.94, "z", 56)).add(round(0.155, 0.16, x, high, z - 1.13, "z", 56, 0.185));
      for (const lz of [-0.88, -1.0]) metal.add(round(0.176, 0.02, x, high, z + lz, "z", 56));
      metal.add(round(0.19, 0.02, x, high, z - 1.215, "z", 56));
      glass.add(round(0.145, 0.012, x, high, z - 1.222, "z", 44));
      // Its small screen on an arm, turned to whoever stands at the desk.
      metal.add(tube([[x + side * 0.3, high + 0.3, z + 0.6], [x + side * 0.3, high + 0.44, z + 0.62], [x + side * 0.3, high + 0.52, z + 0.74]], 0.016, 14, 10));
      dull.box(0.46, 0.3, 0.03, x + side * 0.3, high + 0.55, z + 0.76, { round: 0.012 });
      panes.box(0.436, 0.276, 0.006, x + side * 0.3, high + 0.55, z + 0.774, { round: 0.002 });
      const [left, right] = [x + side * 0.3 - 0.21, x + side * 0.3 + 0.21];
      screens.quad([left, high + 0.42, z + 0.779], [right, high + 0.42, z + 0.779], [right, high + 0.68, z + 0.779], [left, high + 0.68, z + 0.779]);
      // The warm air leaves through the ceiling.
      metal.add(round(0.17, 0.05, x - side * 0.12, high + 0.34, z + 0.34, "y", 40));
      ducts.add(tube([[x - side * 0.12, high + 0.34, z + 0.34], [x - side * 0.12, high + 0.85, z + 0.36], [x - side * 0.1, top - 0.35, z + 0.6], [x - side * 0.1, top + 0.05, z + 0.6]], 0.14, 60, 22));
      metal.box(0.5, 0.04, 0.5, x - side * 0.1, top - 0.025, z + 0.6, { round: 0.012 });
    } else {
      const z = near + 1.75;
      // The tall one: a column with the film gate on top, the lamp house behind on an arm.
      pale.box(0.96, 0.34, 1.5, x, floor + 0.17, z + 0.1, { round: 0.04, segments: 3, shade: 0.7 });
      pale.box(0.46, 2.1, 0.62, x, floor + 1.35, z, { round: 0.05, segments: 4 });
      pale.box(0.78, 0.76, 0.86, x, high + 0.02, z + 0.86, { round: 0.06, segments: 4 });
      metal.add(round(0.19, 0.22, x, high, z + 0.36, "z", 40));
      pale.box(0.2, 0.09, 0.7, x, floor + 0.95, z + 0.6, { round: 0.03, segments: 2 });
      for (let i = 0; i < 7; i += 1) for (const s of [-1, 1]) dull.box(0.012, 0.02, 0.46, x + s * 0.392, high - 0.18 + i * 0.05, z + 0.9);
      dull.box(0.03, 0.62, 0.4, x + side * 0.245, high - 0.02, z, { round: 0.012 });
      dull.box(0.02, 0.24, 0.2, x + side * 0.24, floor + 1.02, z, { round: 0.008 });
      for (let i = 0; i < 6; i += 1) dots.box(0.012, 0.028, 0.034, x + side * 0.253, floor + 1.08 - Math.floor(i / 2) * 0.06, z - 0.04 + (i % 2) * 0.08, { round: 0.004 });
      metal.add(round(0.085, 0.03, x + side * 0.255, floor + 1.3, z, "x", 32));
      // The lens and the wheels the film runs over.
      dull.add(round(0.17, 0.3, x, high, z - 0.44, "z", 44, 0.2)).add(round(0.145, 0.46, x, high, z - 0.76, "z", 44));
      for (const lz of [-0.62, -0.78]) metal.add(round(0.156, 0.018, x, high, z + lz, "z", 44));
      metal.add(round(0.162, 0.05, x, high, z - 0.97, "z", 44));
      glass.add(round(0.115, 0.012, x, high, z - 1.0, "z", 36));
      const wheels = [[-0.1, 0.52, 0.055], [0.1, 0.4, 0.075], [-0.12, 0.24, 0.05], [0.12, 0.06, 0.05], [-0.1, -0.12, 0.05], [0.1, -0.26, 0.075], [-0.08, -0.42, 0.055]];
      for (const [dz, dy, radius] of wheels) metal.add(round(radius, 0.1, x + side * 0.31, high + dy, z + dz, "x", 28)).add(round(radius + 0.014, 0.012, x + side * 0.362, high + dy, z + dz, "x", 28));
      // One reel gives the film, one takes it.
      pale.box(0.12, 0.78, 0.14, x + side * 0.1, high + 0.9, z + 0.08, { round: 0.03, segments: 2 });
      for (const [ry, rz] of [[1.16, 0.08], [-0.92, 0.6]]) metal.add(round(0.03, 0.34, x + side * 0.2, high + ry, z + rz, "x", 20));
      upright(x + side * 0.31, high + 1.16, z + 0.08, 0.45, side, 0.7);
      upright(x + side * 0.31, high - 0.92, z + 0.6, 0.45, side, 0.5);
      const lace = [[-0.235, high + 1.16], ...wheels.map(([dz, dy, radius]) => [dz + Math.sign(dz) * radius, high + dy]), [0.375, high - 0.92]];
      for (let i = 1; i < lace.length; i += 1) { const [[az, ay], [bz, by]] = [lace[i - 1], lace[i]]; film.quad([x + side * 0.275, ay, z + az], [x + side * 0.345, ay, z + az], [x + side * 0.345, by, z + bz], [x + side * 0.275, by, z + bz]); }
      ducts.add(tube([[x, high + 0.36, z + 0.9], [x, high + 0.8, z + 0.92], [x + 0.05, top - 0.3, z + 1.2], [x + 0.05, top + 0.05, z + 1.2]], 0.13, 60, 20));
    }
  }

  // Towers of platters: a post with arms, orange stops at the edge, film as wide as you are tall.
  for (const [x, z] of towers) {
    const back = z + 1.02;
    pale.box(0.4, 1.98, 0.22, x, floor + 0.99, back + 0.12, { round: 0.04, segments: 3 });
    pale.box(1.5, 0.08, 1.7, x, floor + 0.04, z + 0.2, { round: 0.03, segments: 2, shade: 0.6 });
    const levels = imax ? 4 : 3;
    for (let i = 0; i < levels; i += 1) {
      const y = floor + 0.42 + i * (imax ? 0.44 : 0.5);
      dull.box(0.16, 0.07, 1.1, x, y - 0.06, z + 0.5, { round: 0.02 });
      disc(x, y, z, 0.96, { wound: [0.88, 0.5, 0.74, 0.3][i] });
      for (const angle of [0.5, 2.1, 3.7, 5.3]) hose.add(round(0.022, 0.12, x + Math.cos(angle) * 1.01, y + 0.03, z + Math.sin(angle) * 1.01, "y", 14));
    }
  }
  // Along the walls: racks with servers and amplifiers, or a bench to wind the reels on.
  const [cabinets, faces, small] = [new Parts(), new Parts(), new Parts()];
  const chance = seeded(23);
  for (const [x, z] of sides) {
    const way = Math.sign(-x);
    if (digital) {
      for (const at_ of [-0.64, 0, 0.64]) {
        cabinets.box(0.8, 2.06, 0.62, x, floor + 1.05, z + at_, { round: 0.015 });
        const front = x + way * 0.405;
        for (let y = floor + 0.18; y < floor + 1.95;) {
          const tall_ = chance() < 0.3 ? 0.27 : 0.125;
          if (y + tall_ > floor + 2.02) break;
          faces.box(0.02, tall_ - 0.014, 0.54, front, y + tall_ / 2, z + at_, { round: 0.005, shade: 0.45 + chance() * 0.75 });
          const many = 1 + Math.floor(chance() * 6);
          for (let i = 0; i < many; i += 1) small.box(0.006, 0.011, 0.011, front + way * 0.012, y + tall_ - 0.045, z + at_ - 0.22 + i * 0.03);
          if (tall_ > 0.2) for (const k of [-0.1, 0.12]) hubs(faces, front + way * 0.018, y + 0.1, z + at_ + k);
          y += tall_;
        }
      }
    } else {
      faces.box(0.78, 0.05, 2, x, floor + 0.92, z, { round: 0.012, shade: 1.3 });
      cabinets.box(0.7, 0.5, 0.62, x, floor + 0.62, z + 0.62, { round: 0.012 });
      for (const [lx, lz] of [[-0.33, -0.94], [0.33, -0.94], [-0.33, 0.94], [0.33, 0.94]]) metal.box(0.045, 0.9, 0.045, x + lx, floor + 0.45, z + lz);
      for (const [rz, wound] of [[-0.55, 0.82], [0.5, 0.4]]) { metal.box(0.05, 0.42, 0.07, x - way * 0.02, floor + 1.15, z + rz, { round: 0.01 }); metal.add(round(0.02, 0.16, x + way * 0.06, floor + 1.34, z + rz, "x", 16)); upright(x + way * 0.12, floor + 1.34, z + rz, 0.34, way, wound, false); }
      film.quad([x + way * 0.105, floor + 1.62, z - 0.55], [x + way * 0.135, floor + 1.62, z - 0.55], [x + way * 0.135, floor + 1.48, z + 0.5], [x + way * 0.105, floor + 1.48, z + 0.5]);
      // Across from it full reels wait on the wall.
      for (let i = 0; i < 6; i += 1) { const [ry, rz] = [floor + 0.95 + Math.floor(i / 3) * 0.95, z - 0.95 + (i % 3) * 0.95]; metal.add(round(0.025, 0.2, half - 0.12, ry, rz, "x", 14)); upright(half - 0.16, ry, rz, 0.38, -1, [0.86, 0.7, 0.8, 0.6, 0.86, 0.75][i], false); }
    }
  }
  if (sides.length) { group.add(cabinets.mesh(black), faces.mesh(dark)); if (digital) group.add(small.mesh(coat([0.95, 0.9, 0.8], { glow: 1.6 }))); }
  const skins = [[pale, cream], [metal, steel], [dull, dark], [hose, orange], [ducts, coat([0.03, 0.03, 0.031], { gloss: 0.35, ribs: 95 })], [dots, coat([1, 0.42, 0.12], { glow: 1.7 })], [glass, coat([0.9, 0.94, 1], { glow: 2.6 })], [film, coat([0.05, 0.035, 0.028], { bothSides: true, gloss: 1.1 })]];
  for (const [parts, skin] of skins) if (parts.list.length) group.add(parts.mesh(skin));
  const sign = imax ? letters("IMAX") : digital ? letters("4K") : null;
  if (sign) group.add(signs.mesh(coat(room.id === "noir" ? [0.2, 0.2, 0.2] : [0.02, 0.02, 0.02], { map: sign, bothSides: true })));
  const card = digital ? facts(room) : null;
  if (card) group.add(panes.mesh(coat([0.004, 0.004, 0.004], { gloss: 0.25 })), screens.mesh(coat([1, 0.97, 0.92], { map: card, glow: 1.1 })));

  /* The back wall: racks with small lights, film in cans, a door. */
  const [racks, boards, lights] = [new Parts(), new Parts(), new Parts()];
  const random = seeded(7);
  for (let i = 0; i < (imax ? 5 : 3); i += 1) {
    const x = -half + 1.2 + i * 0.78;
    racks.box(0.72, 2.2, 0.6, x, floor + 1.1, far - 0.34, { round: 0.015 });
    for (let unit = 0; unit < 11; unit += 1) {
      const y = floor + 0.24 + unit * 0.18;
      racks.box(0.62, 0.155, 0.03, x, y, far - 0.65, { round: 0.006, shade: 0.5 + random() * 0.9 });
      const many = Math.floor(random() * 5);
      for (let n = 0; n < many; n += 1) lights.box(0.012, 0.012, 0.006, x - 0.25 + n * 0.035, y + 0.03, far - 0.668);
    }
  }
  const from = imax ? 0.6 : -1.6;
  const cans = [];
  for (let shelf = 0; shelf < 4; shelf += 1) {
    const y = floor + 0.3 + shelf * 0.56;
    boards.box(3.4, 0.03, 0.5, from + 1.7, y, far - 0.28);
    for (let x = from + 0.3; x < from + 3.3; x += 0.47) { const many = 1 + Math.floor(random() * (fine ? 5 : 3)); for (let i = 0; i < (digital ? Math.min(2, many) : many); i += 1) cans.push(digital ? place(x, y + 0.095 + i * 0.158, far - 0.29, (random() - 0.5) * 0.16) : place(x, y + 0.047 + i * 0.062, far - 0.29, random() * 3)); }
  }
  for (const x of [from, from + 3.4]) boards.box(0.04, 2.1, 0.5, x, floor + 1.05, far - 0.28);
  // Film comes in round cans, a digital film as a drive in a hard case.
  const can = digital
    ? new Parts().box(0.38, 0.15, 0.3, 0, 0, 0, { round: 0.025, segments: 3 }).box(0.386, 0.012, 0.306, 0, 0.022, 0, { shade: 0.3 }).box(0.13, 0.03, 0.03, 0, 0.01, -0.16, { round: 0.01, shade: 0.4 }).geometry()
    : new Parts().add(new CylinderGeometry(0.2, 0.2, 0.052, 40)).add(new CylinderGeometry(0.206, 0.206, 0.02, 40).translate(0, 0.014, 0)).geometry();
  const doorAt = imax ? 5.9 : 3.8;
  boards.box(1.08, 2.16, 0.05, doorAt, floor + 1.08, far - 0.02, { round: 0.01, shade: 1.6 }).box(0.94, 2.06, 0.05, doorAt, floor + 1.03, far - 0.05, { round: 0.01, shade: 2.4 });
  metalKnob(boards, doorAt - 0.36, floor + 1.02, far - 0.11);
  group.add(racks.mesh(dark), lights.mesh(coat([0.95, 0.9, 0.8], { glow: 1.6 })), boards.mesh(black), instances(shaded(can), coat(digital ? [0.035, 0.035, 0.037] : [0.13, 0.13, 0.135], { gloss: digital ? 0.3 : 0.8 }), cans));

  // Long lamps under the ceiling, on rails.
  const tubes = new Parts();
  const rails = new Parts();
  for (const { x, z } of lamps) { rails.box(0.16, 0.05, 1.9, x, top - 0.05, z, { round: 0.012 }); tubes.box(0.09, 0.02, 1.8, x, top - 0.082, z, { round: 0.008 }); }
  group.add(tubes.mesh(glowing), rails.mesh(black));

  const desk = buildDesk({ z: table.z, floor, shared, lamps, coat });
  group.add(desk.group);
  return { group, desk, dispose: () => { desk.dispose(); sign?.dispose(); card?.dispose(); }, turn: (delta) => turning.forEach(({ reel, speed }) => { reel.rotation.y -= delta * speed * 2.4; }) };
}

function metalKnob(parts, x, y, z) { parts.box(0.14, 0.024, 0.024, x, y, z, { round: 0.008, shade: 6 }).box(0.03, 0.12, 0.02, x + 0.055, y, z + 0.03, { round: 0.006, shade: 6 }); }
// The two fans on the front of an amplifier.
function hubs(parts, x, y, z) { parts.add(round(0.075, 0.012, x, y, z, "x", 26), 0.25).add(round(0.03, 0.016, x, y, z, "x", 18), 1.4); }

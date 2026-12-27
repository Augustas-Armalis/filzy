import { CylinderGeometry, DoubleSide, Group, ShaderMaterial, TorusGeometry, Vector3 } from "three";
import { instances, Parts, place, plain, seeded, shaded } from "@/pages/movie/theatre/parts";
import { boothOf } from "@/pages/movie/theatre/rooms";
import { FINISH } from "@/pages/movie/theatre/surfaces";

/*
  The projection booth behind the back wall of every hall: a small room with a wide
  window, one projector (two of them for IMAX), reels that turn while something runs,
  and shelves full of film. You fly in through the window, or a button takes you there.
  It has lamps of its own, so it is never as dark as the hall. From below it is only a
  faint glow behind the window. What you do in there is in FlyBar.jsx.
*/
function paint(shared, lamps, tone, { gloss = 0, glow = 0, bothSides = false } = {}) {
  return new ShaderMaterial({
    side: bothSides ? DoubleSide : 0,
    vertexShader: `attribute float shade; varying vec3 vAt; varying vec3 vFace; varying float vShade;
      void main() { mat4 all = modelMatrix;
        #ifdef USE_INSTANCING
          all = all * instanceMatrix;
        #endif
        vec4 at = all * vec4(position, 1.0); vAt = at.xyz; vFace = mat3(all) * normal; vShade = shade; gl_Position = projectionMatrix * viewMatrix * at; }`,
    fragmentShader: `${FINISH} uniform vec3 uTone; uniform vec3 uLamps[2]; uniform float uGloss; uniform float uShine; uniform float uBooth; varying vec3 vAt; varying vec3 vFace; varying float vShade;
      void main() {
        vec3 face = normalize(vFace); vec3 eye = normalize(cameraPosition - vAt); if (dot(face, eye) < 0.0) face = -face;
        float light = 0.3 + 0.12 * face.y; float shine = 0.0;
        for (int i = 0; i < 2; i++) { vec3 to = uLamps[i] - vAt; float far = dot(to, to); vec3 way = to / sqrt(far);
          light += max(dot(face, way) * 0.85 + 0.15, 0.0) * 3.6 / (1.0 + far * 0.8); shine += pow(max(dot(face, normalize(way + eye)), 0.0), 46.0) * 2.2 / (1.0 + far); }
        gl_FragColor = vec4(finish((uTone * light * vShade * vec3(1.0, 0.9, 0.78) + shine * uGloss * vec3(1.0, 0.92, 0.82) + uTone * uShine) * uBooth), 1.0); }`,
    uniforms: { uPresence: shared.uPresence, uTime: shared.uTime, uBooth: shared.uBooth, uTone: { value: new Vector3(...tone) }, uLamps: { value: lamps }, uGloss: { value: gloss }, uShine: { value: glow } },
  });
}

export function buildBooth(room, shared, fine) {
  const { near, far, half, floor, top, high, open, machines } = boothOf(room);
  const group = new Group();
  const inner = near + 0.32;
  const lamps = [new Vector3(-2.3, top - 0.35, near + 2.6), new Vector3(2.3, top - 0.35, near + 3.4)];
  const coat = (...rest) => paint(shared, lamps, ...rest);
  const [dark, steel, black] = [coat([0.05, 0.05, 0.052], { gloss: 0.35 }), coat([0.24, 0.24, 0.25], { gloss: 0.9 }), coat([0.018, 0.018, 0.019], { gloss: 0.5 })];

  const { half: w, low, high: up } = open;
  const walls = new Parts()
    .quad([-half, floor, far], [-half, top, far], [half, top, far], [half, floor, far], [0.5, 0.9, 0.9, 0.5])
    .quad([-half, floor, inner], [-half, top, inner], [-half, top, far], [-half, floor, far], [0.5, 0.9, 0.9, 0.5])
    .quad([half, floor, far], [half, top, far], [half, top, inner], [half, floor, inner], [0.5, 0.9, 0.9, 0.5])
    .quad([-half, floor, inner], [half, floor, inner], [half, low, inner], [-half, low, inner], [0.4, 0.4, 0.8, 0.8])
    .quad([-half, up, inner], [half, up, inner], [half, top, inner], [-half, top, inner], 0.8)
    .quad([-half, low, inner], [-w, low, inner], [-w, up, inner], [-half, up, inner], 0.8)
    .quad([w, low, inner], [half, low, inner], [half, up, inner], [w, up, inner], 0.8);
  const slab = new Parts()
    .quad([-half, floor, far], [half, floor, far], [half, floor, inner], [-half, floor, inner], 0.7)
    .quad([-half, top, inner], [half, top, inner], [half, top, far], [-half, top, far], 0.6);
  group.add(walls.mesh(coat([0.085, 0.083, 0.08], { bothSides: true })), slab.mesh(coat([0.04, 0.04, 0.041], { bothSides: true, gloss: 0.12 })));

  // The window's own frame, through the wall into the hall.
  const deep = inner - near + 0.12;
  const at = (near - 0.06 + inner + 0.06) / 2;
  const frame = new Parts()
    .box(w * 2 + 0.16, 0.08, deep, 0, low - 0.04, at).box(w * 2 + 0.16, 0.08, deep, 0, up + 0.04, at)
    .box(0.08, up - low, deep, -w - 0.04, (low + up) / 2, at).box(0.08, up - low, deep, w + 0.04, (low + up) / 2, at);
  group.add(frame.mesh(black));

  // The machines. Each looks through the window at the middle of the screen.
  const [body, metal, dot, glass] = [new Parts(), new Parts(), new Parts(), new Parts()];
  const round = (radius, length, x, y, z, axis, sides = 28, end = radius) => { const shape = plain(new CylinderGeometry(end, radius, length, sides)); if (axis === "z") shape.rotateX(Math.PI / 2); if (axis === "x") shape.rotateZ(Math.PI / 2); return shape.translate(x, y, z); };
  const reels = [];
  const imax = machines.length > 1;
  for (const x of machines) {
    const z = near + 2.05;
    body.box(1.12, 1.02, 1.9, x, high - 0.08, z, { round: 0.07, segments: 3 }).box(0.9, high - 0.6 - floor, 1.5, x, (floor + high - 0.6) / 2, z, { round: 0.03, segments: 1, shade: 0.7 });
    body.box(1.16, 0.05, 1.94, x, high - 0.42, z, { shade: 0.35 });
    for (let i = 0; i < 7; i += 1) for (const side of [-1, 1]) body.box(0.012, 0.03, 0.62, x + side * 0.562, high + 0.02 + i * 0.055, z + 0.45, { shade: 0.2 });
    metal.add(round(0.2, 0.5, x, high, near + 0.9, "z", 32, 0.2)).add(round(0.245, 0.09, x, high, near + 0.72, "z", 32)).add(round(0.225, 0.06, x, high, near + 1.0, "z", 32));
    glass.add(round(0.165, 0.02, x, high, near + 0.66, "z", 28));
    metal.add(round(0.17, top - high - 0.42, x, (top + high + 0.42) / 2, z + 0.55, "y", 24));
    for (let i = 0; i < 3; i += 1) dot.box(0.03, 0.012, 0.012, x - 0.36 + i * 0.075, high + 0.28, z + 0.956);
    body.box(0.5, 0.26, 0.02, x + 0.2, high + 0.18, z + 0.952, { round: 0.01, shade: 0.25 });
    if (!imax) for (const [ahead, size] of [[-0.62, 0.4], [0.02, 0.34]]) reels.push({ x: x - 0.38, y: high + 0.52 + size, z: z + ahead, size, axis: "x" });
  }
  // IMAX film runs flat: big platters on a stand of their own.
  if (imax) {
    metal.add(round(0.05, 1.9, -half + 1.25, floor + 0.95, near + 3.9, "y", 16));
    for (let i = 0; i < 3; i += 1) reels.push({ x: -half + 1.25, y: floor + 0.55 + i * 0.55, z: near + 3.9, size: 0.86, axis: "y" });
  }
  group.add(body.mesh(dark), metal.mesh(steel), dot.mesh(coat([0.5, 0.42, 0.3], { glow: 1.6 })), glass.mesh(coat([0.9, 0.92, 1], { glow: 2.4 })));

  // A reel: two thin discs with film wound between them, and holes to see it turn.
  const turning = reels.map(({ x, y, z, size, axis }) => {
    const reel = new Group();
    const thick = axis === "y" ? 0.05 : 0.07;
    const film = new Parts().add(plain(new CylinderGeometry(size * 0.78, size * 0.78, thick * 0.8, 40)));
    const rims = new Parts();
    for (const side of axis === "y" ? [-1] : [-1, 1]) {
      const flat = (shape) => shape.translate(0, side * thick * 0.5, 0);
      rims.add(flat(plain(new TorusGeometry(size, 0.012, 6, 48).rotateX(Math.PI / 2)))).add(flat(plain(new CylinderGeometry(size * 0.24, size * 0.24, 0.02, 24))));
      for (let i = 0; i < 5; i += 1) rims.add(plain(new CylinderGeometry(0.02, 0.045, size * 0.98, 6)).rotateZ(Math.PI / 2).translate(size * 0.5, side * thick * 0.55, 0).rotateY((i * Math.PI * 2) / 5));
    }
    rims.add(plain(new CylinderGeometry(size * 0.1, size * 0.1, thick * 2.2, 16)));
    reel.add(film.mesh(black), rims.mesh(steel));
    if (axis === "x") reel.rotation.z = Math.PI / 2;
    reel.position.set(x, y, z);
    group.add(reel);
    return { reel, speed: 0.55 / size };
  });

  // Shelves with film cans along the right wall and boxes at the back.
  const boards = new Parts();
  const random = seeded(7);
  const cans = [];
  const boxes = new Parts();
  for (let shelf = 0; shelf < 5; shelf += 1) {
    const y = floor + 0.35 + shelf * 0.54;
    boards.box(0.46, 0.03, 3.3, half - 0.25, y, near + 3.1);
    for (let z = near + 1.65; z < near + 4.6; z += 0.44) {
      const many = 2 + Math.floor(random() * (fine ? 6 : 3));
      for (let i = 0; i < many; i += 1) cans.push(place(half - 0.25 + (random() - 0.5) * 0.03, y + 0.04 + i * 0.052, z + (random() - 0.5) * 0.03, random() * 3, [1, 1, 1]));
    }
    if (shelf < 4) {
      boards.box(3.2, 0.03, 0.42, 0.9, y, far - 0.23);
      for (let x = -0.62; x < 2.4; x += 0.115) if (random() > 0.16) { const tall = 0.3 + random() * 0.12; boxes.box(0.09, tall, 0.28, x, y + 0.015 + tall / 2, far - 0.22, { shade: 0.35 + random() * 0.9 }); }
    }
  }
  group.add(boards.mesh(black), boxes.mesh(coat([0.17, 0.165, 0.155])), instances(shaded(new CylinderGeometry(0.19, 0.19, 0.046, 26)), steel, cans));

  const tubes = new Parts();
  for (const { x, z } of lamps) tubes.box(0.07, 0.03, 1.3, x, top - 0.06, z, { round: 0.012 });
  group.add(tubes.mesh(coat([1, 0.86, 0.68], { glow: 2.6 })));
  return { group, turn: (delta) => turning.forEach(({ reel, speed }) => { reel.children.forEach((part) => { part.rotation.y -= delta * speed * 2.4; }); }) };
}

import { BufferAttribute, BufferGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, Path, PlaneGeometry, Shape, ShapeGeometry, SphereGeometry, TorusGeometry, Vector2 } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { buildBooth } from "@/pages/movie/theatre/booth";
import { boothOf, floorAt, hallDepth, polishedTo, rowZ, seatX, stageOf, wallOf } from "@/pages/movie/theatre/rooms";
import { glowPoints, instances, Parts, place, plain, Prints, shaded } from "@/pages/movie/theatre/parts";
import { Seating } from "@/pages/movie/theatre/seats";
import { aura, beam, bloom, dust, emitter, halo, heights, mirror, print, spillOver, surface, wash } from "@/pages/movie/theatre/surfaces";
import { doorsOf, toHall } from "@/pages/movie/theatre/stadium/doors";
import { coats, frame, leaf as hang } from "@/pages/movie/theatre/stadium/leaf";
import { exitSign, floorShade, letters, SIGN, signGlow } from "@/pages/movie/theatre/textures";

/*
  Builds the halls. All four share their bones: stepped floor, aisles with step
  lights, painted row letters, carpet up to the screen or a polished floor there, exits,
  speakers and the projector's window. Walls, ceiling and seats are their own.
*/
const STEPS = 36;

function bones(room, shared, { carpet, trim = [1, 0.8, 0.56], letter = 0.5, closing = 0.09, edge: metal = [0.16, 0.15, 0.14], panel }) {
  const { width: wide, height: tall } = room.room;
  const depth = hallDepth(room);
  const half = wide / 2;
  const { rows, rowPitch, rise, middle, pitch, aisle, perSide } = room.seats;
  const group = new Group();

  const edge = (row, x) => (row <= 0 ? 0 : rowZ(room, Math.min(row, rows), x) - rowPitch * 0.6);

  // The stepped floor, one wide step for every row.
  const floor = new Parts();
  for (let row = 0; row <= rows; row += 1) {
    const y = floorAt(room, row);
    for (let i = 0; i < STEPS; i += 1) {
      const x0 = -half + (i / STEPS) * wide;
      const x1 = -half + ((i + 1) / STEPS) * wide;
      const far = (x) => (row === rows ? depth : edge(row + 1, x));
      floor.quad([x0, y, far(x0)], [x1, y, far(x1)], [x1, y, edge(row, x1)], [x0, y, edge(row, x0)]);
      if (row > 0) floor.quad([x0, y, edge(row, x0)], [x1, y, edge(row, x1)], [x1, y - rise, edge(row, x1)], [x0, y - rise, edge(row, x0)], [0.9, 0.9, 0.3, 0.3]);
    }
  }
  // Four aisles, two between the blocks and one along each wall. Every row has a half
  // step, each step a rounded metal edge and under it a line of light.
  const strips = new Parts();
  const nosing = new Parts();
  const marks = new Prints();
  const lights = [];
  const spots = [];
  const outer = Math.abs(seatX(room, 1)) + pitch * 0.62;
  const walk = Math.min(1.7, half - outer - 0.75);
  for (const [x, broad] of [-1, 1].flatMap((side) => [[side * ((middle * pitch) / 2 + aisle / 2), aisle * 0.92], [side * (outer + 0.12 + walk / 2), walk]])) {
    for (let row = 1; row <= rows; row += 1) {
      const y = floorAt(room, row);
      const z = edge(row, x);
      const long = rowPitch * 0.4;
      floor.box(broad, rise / 2, long, x, y - rise * 0.75, z - long / 2, { shade: 0.95 });
      for (const [level, at] of [[y, z], [y - rise / 2, z - long]]) {
        nosing.box(broad, 0.022, 0.05, x, level + 0.002, at + 0.012, { round: 0.01 });
        strips.box(broad * 0.94, 0.011, 0.01, x, level - 0.024, at - 0.006);
        lights.push([x - broad * 0.26, level - 0.035, at - 0.04], [x + broad * 0.26, level - 0.035, at - 0.04]);
      }
    }
  }
  // A panel closes every row where it meets an aisle, with a small light at its foot.
  const panels = new Parts();
  const feet = new Parts();
  for (let row = 0; row < rows; row += 1) {
    for (const seat of [1, perSide, perSide + 1, perSide + middle, perSide + middle + 1, perSide * 2 + middle]) {
      const left = seat === 1 || seat === perSide + 1 || seat === perSide + middle + 1;
      const x = seatX(room, seat) + (left ? -1 : 1) * (pitch / 2 + closing);
      const [y, z] = [floorAt(room, row), rowZ(room, row, x)];
      const turn = Math.atan(2 * room.seats.curve * x);
      panels.box(0.045, 0.66, 0.66, x, y + 0.33, z + 0.05, { round: 0.02, segments: 2, turn, shade: (px, py) => 0.35 + 0.65 * Math.min(1, py / 0.6) });
      const out = x + (left ? -0.028 : 0.028);
      feet.box(0.008, 0.02, 0.2, out, y + 0.16, z + 0.05, { turn });
      lights.push([out + (left ? -0.04 : 0.04), y + 0.13, z + 0.05]);
    }
  }
  for (const side of [-1, 1]) {
    const x = side * ((middle * pitch) / 2 + aisle / 2);
    for (let row = 0; row < rows; row += 1) {
      const y = floorAt(room, row) + 0.006;
      const z = edge(row, x) + rowPitch * (row ? 0.4 : 0);
      const at = row ? z : rowZ(room, 0, x) - 0.1;
      const s = 0.17;
      marks.quad([x - s, y, at + s], [x + s, y, at + s], [x + s, y, at - s], [x - s, y, at - s], [row / 16, (row + 1) / 16]);
    }
  }
  return {
    group, wide, tall, depth, half,
    finish(seats) {
      seats.seats.forEach(({ x, z }) => spots.push({ x, z: z + 0.1 }));
      const shade = { texture: floorShade({ width: wide, depth, spots, spread: Math.max(0.72, pitch * 0.98) }), width: wide, depth };
      const ground = floor.mesh(surface(shared, { map: "carpet", span: 0.6, bump: 0.6, sheen: 0.55, floor: shade, ...carpet }));
      ground.userData.height = heights(shared);
      group.add(ground);
      group.add(strips.mesh(emitter(shared, { color: trim, level: 1.6, always: 0.05 })), feet.mesh(emitter(shared, { color: trim, level: 1.3, always: 0.045 })));
      group.add(nosing.mesh(surface(shared, { tone: metal, gloss: 0.12, rough: 0.14, sheen: 0.3 })));
      const ends = panels.mesh(surface(shared, { tone: [0.02, 0.019, 0.018], map: "weave", span: 0.14, bump: 0.35, sheen: 0.35, ...panel }));
      ends.userData.height = heights(shared);
      group.add(ends);
      group.add(glowPoints(halo(shared, { color: trim.map((value) => value * 0.075), size: 0.42, always: 0.05 }), lights));
      group.add(marks.mesh(print(shared, { texture: letters(16), level: letter, always: 0.012, cut: true }), 2));
      group.add(seats.group);
    },
    // The wall the screen hangs on, with a hole exactly the size of the screen.
    screenWall(material) {
      const { width, height, bottom } = wallOf(room);
      const s = width / 2;
      const top = bottom + height;
      const parts = new Parts()
        .quad([-half, 0, 0], [half, 0, 0], [half, bottom, 0], [-half, bottom, 0])
        .quad([-half, top, 0], [half, top, 0], [half, tall, 0], [-half, tall, 0])
        .quad([-half, bottom, 0], [-s, bottom, 0], [-s, top, 0], [-half, top, 0])
        .quad([s, bottom, 0], [half, bottom, 0], [half, top, 0], [s, top, 0]);
      group.add(parts.mesh(material));
      group.userData.wall = material;
      const air = new Mesh(new PlaneGeometry(wide, tall).translate(0, tall / 2, 0.06), bloom(shared));
      air.renderOrder = 4;
      const around = new Mesh(new PlaneGeometry(wide, tall).translate(0, tall / 2, 0.05), spillOver(shared));
      around.renderOrder = 3;
      group.add(air, around);
    },
    shell(material, { shade = 1 } = {}) {
      const s = shade;
      const { half: w, low, high: up } = boothOf(room).open;
      group.add(new Parts()
        .quad([-half, 0, depth], [-half, 0, 0], [-half, tall, 0], [-half, tall, depth], [0.6 * s, 0.7 * s, 0.9 * s, 0.7 * s])
        .quad([half, 0, 0], [half, 0, depth], [half, tall, depth], [half, tall, 0], [0.7 * s, 0.6 * s, 0.7 * s, 0.9 * s])
        // The back wall has the booth's window in it.
        .quad([half, 0, depth], [-half, 0, depth], [-half, low, depth], [half, low, depth], [0.6, 0.6, 0.75, 0.75].map((value) => value * s))
        .quad([half, up, depth], [-half, up, depth], [-half, tall, depth], [half, tall, depth], 0.8 * s)
        .quad([half, low, depth], [w, low, depth], [w, up, depth], [half, up, depth], 0.77 * s)
        .quad([-w, low, depth], [-half, low, depth], [-half, up, depth], [-w, up, depth], 0.77 * s)
        .mesh(material));
    },
    lid(material, shade = 1) {
      group.add(new Parts().quad([-half, tall, 0], [half, tall, 0], [half, tall, depth], [-half, tall, depth], shade).mesh(material));
    },
    // In front of the screen the carpet simply goes on. With the shiny floor switched on
    // a black mirror lies over it, see polish() in engine.js. A raised stage keeps its edge.
    stage({ material }) {
      const [deep, high] = [polishedTo(room), stageOf(room)];
      const top = () => new Parts().quad([-half, high, deep], [half, high, deep], [half, high, 0], [-half, high, 0], [1, 1, 0.8, 0.8]);
      const line = new Parts().box(wide - 1, 0.018, 0.02, 0, Math.max(0.03, high - 0.03), deep + 0.012).mesh(emitter(shared, { color: trim, level: 0.9, always: 0.012 }));
      const boards = top().mesh(surface(shared, { ...material, mirror: true }));
      boards.userData.height = heights(shared);
      const glass = new Mesh(new PlaneGeometry(wide, deep).rotateX(-Math.PI / 2).translate(0, high + 0.015, deep / 2), mirror(shared, deep));
      glass.renderOrder = 3;
      const [shiny, matte] = [new Group(), new Group()];
      shiny.add(boards, glass);
      if (high > 0.05) {
        const cloth = top().mesh(surface(shared, { map: "carpet", span: 0.6, bump: 0.6, sheen: 0.55, ...carpet }));
        cloth.userData.height = heights(shared);
        matte.add(cloth);
        group.add(line, new Parts().quad([-half, 0, deep], [half, 0, deep], [half, high, deep], [-half, high, deep], [0.4, 0.4, 0.9, 0.9]).mesh(surface(shared, material)));
      } else shiny.add(line);
      group.add(shiny, matte);
      group.userData.floor = { half, high, deep, shiny, matte };
    },
    // Every door hangs on its own hinge, see doors.js for where they are and what they are for.
    exits() {
      const stock = { frames: new Parts(), steel: new Parts() };
      const signs = new Prints();
      const glows = [];
      const coat = coats(shared);
      group.userData.doors = doorsOf(room).map((door) => {
        const { width, height, yaw } = door;
        const at = (x, y, z) => { const spot = toHall(door, { x, y, z }); return [spot.x, spot.y, spot.z]; };
        const leaf = hang(door, coat);
        leaf.position.set(...at(-width / 2, 0, 0));
        leaf.rotation.y = yaw;
        // From the wall to the leaf, so an open door leads somewhere.
        const deep = Math.abs(yaw) > 3 ? 0.14 : half - Math.abs(door.x) + 0.05;
        frame(door, deep, (kind, w, h, d, x, y, z) => stock[kind].box(w, h, d, ...at(x, y, z), { turn: yaw }));
        const [low, high] = [height + 0.22, height + 0.43];
        signs.quad(at(-0.28, low, 0.08), at(0.28, low, 0.08), at(0.28, high, 0.08), at(-0.28, high, 0.08));
        glows.push(at(0, height + 0.33, 0.17));
        group.add(leaf);
        return leaf;
      });
      group.add(stock.frames.mesh(coat.lacquer), stock.steel.mesh(coat.steel));
      group.add(signs.mesh(print(shared, { texture: exitSign(), level: 0.9, always: 0.12 })));
      group.add(glowPoints(halo(shared, { color: [0.004, 0.05, 0.022], size: 1.5, always: 0.2 }), glows));
    },
    // Speakers along the walls, tipped towards the seats.
    speakers({ high, inset = 0.5, count = 5 }) {
      const boxes = new Parts();
      for (let i = 0; i < count; i += 1) {
        const z = 5 + (i * (depth - 8)) / (count - 1);
        for (const side of [-1, 1]) {
          const y = high + Math.max(0, (z - 9) * 0.05);
          boxes.box(0.42, 0.66, 0.5, side * (half - inset), y, z, { round: 0.03, segments: 2, turn: side * -0.3 });
          boxes.box(0.03, 0.5, 0.36, side * (half - inset - 0.215), y, z + 0.06, { round: 0.012, turn: side * -0.3, shade: 0.3 });
        }
      }
      group.add(boxes.mesh(surface(shared, { tone: [0.028, 0.027, 0.026], gloss: 0.03, rough: 0.25 })));
    },
    projector(fine) {
      const { high, machines, imax } = boothOf(room);
      const { width, bottom, height } = wallOf(room);
      const corners = [[-width / 2, bottom], [width / 2, bottom], [width / 2, bottom + height], [-width / 2, bottom + height]];
      const positions = []; const along = []; const edge = [];
      // One cone of light out of every machine.
      for (const x of machines) corners.forEach((corner, index) => {
        const next = corners[(index + 1) % 4];
        positions.push(x, high, depth - 0.1, corner[0], corner[1], 0.02, next[0], next[1], 0.02);
        along.push(0, 1, 1);
        edge.push(0, -1, 1);
      });
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
      geometry.setAttribute("along", new BufferAttribute(new Float32Array(along), 1));
      geometry.setAttribute("edge", new BufferAttribute(new Float32Array(edge), 1));
      const cone = new Mesh(geometry, beam(shared, imax ? 1 : 0.5));
      cone.renderOrder = 6;
      const specks = [];
      for (let i = 0; i < 260; i += 1) {
        const [a, c, t] = [0.618034, 0.754878, 0.569840].map((step, index) => (0.37 * (index + 1) + i * step) % 1);
        const far = 0.12 + 0.8 * t;
        specks.push([(a - 0.5) * width * far + machines[i % machines.length] * (1 - far), high + (bottom + c * height - high) * far, (depth - 0.1) * (1 - far)]);
      }
      const motes = glowPoints(dust(shared), specks);
      motes.renderOrder = 6;
      group.add(motes);
      group.add(cone, glowPoints(halo(shared, { color: [0.8, 0.76, 0.7], size: 1, always: 0.3 }), machines.map((x) => [x, high, depth - 0.25])));
      group.userData.booth = buildBooth(room, shared, fine);
      group.add(group.userData.booth.group);
    },
    // Downlights sunk into the ceiling. The same grid lights the seats in the shader.
    downlights({ gap: [gx, gz], reach, from = 4, power, size = 0.07, extra = 0, drop = 0 }) {
      const discs = []; const glows = [];
      const start = from % gz;
      for (let z = start; z < depth - 1.5; z += gz) {
        if (z < from - 0.01) continue;
        for (let x = 0; x <= reach + 0.01; x += gx) for (const side of x ? [-1, 1] : [1]) { discs.push(place(side * x, tall - 0.015 - drop, z)); glows.push([side * x, tall - 0.08 - drop, z]); }
      }
      for (let i = 0; i < extra; i += 1) {
        const x = (((i * 0.618034) % 1) - 0.5) * (wide - 3);
        const z = 2.5 + ((i * 0.754878) % 1) * (depth - 4.5);
        discs.push(place(x, tall - 0.015, z, 0, [0.55, 1, 0.55])); glows.push([x, tall - 0.08, z]);
      }
      group.add(instances(shaded(new CylinderGeometry(size, size, 0.02, 14)), emitter(shared, { color: [1, 0.9, 0.76], level: 5 }), discs));
      group.add(glowPoints(halo(shared, { color: [0.3, 0.25, 0.19], size: 0.75 }), glows));
      return { down: [gx, gz, tall, power], downEdge: [reach + 0.1, from - 0.1, depth - 1.5, start] };
    },
  };
}

const rakeOf = (room, lift = 0) => [room.seats.first, room.seats.rowPitch, room.seats.rise, room.seats.rows + lift];

/* Vilnia: all black, long curved rows, dotted carpet, a ceiling of pinpoints. */
function vilnia(room, shared, fine) {
  const hall = bones(room, shared, { carpet: { tone: [0.021, 0.0205, 0.0205] }, trim: [1, 0.88, 0.72] });
  const { group, wide, tall, depth, half } = hall;
  const gap = 2.6;
  hall.shell(surface(shared, { tone: [0.012, 0.012, 0.012] }));
  hall.lid(surface(shared, { tone: [0.009, 0.009, 0.009] }));
  hall.screenWall(surface(shared, { tone: [0.012, 0.012, 0.012], map: "weave", span: 0.4 }));
  // Tall perforated panels with a thin shadow between them.
  const panels = [];
  for (let z = 1.45; z < depth; z += gap) for (const side of [-1, 1]) panels.push([side, z]);
  const boards = new Parts();
  panels.forEach(([side, z]) => {
    for (let y = 0; y < tall; y += 4.1) boards.box(0.2, 4.04, gap - 0.05, side * (half - 0.1), y + 2.05, z, { round: 0.02, shade: (x, high) => 0.75 + 0.25 * (high / tall) });
  });
  group.add(boards.mesh(surface(shared, { tone: [0.05, 0.048, 0.047], map: "weave", span: 0.35, bump: 0.4, pattern: 3, wash: [gap * 2, 1.45 + gap / 2 + gap, 3.1, 34], rake: rakeOf(room) })));
  // A line of light that climbs along the wall with the rows.
  const line = new Parts();
  const rail = new Parts();
  for (let z = 1.5; z < depth - 0.4; z += 0.5) {
    const y = (at) => 1.05 + floorAt(room, Math.max(0, Math.min(room.seats.rows, (at - room.seats.first) / room.seats.rowPitch + 0.4)));
    for (const side of [-1, 1]) {
      const x = side * (half - 0.235);
      const [a, b] = side < 0 ? [z + 0.5, z] : [z, z + 0.5];
      line.quad([x, y(a), a], [x, y(b), b], [x, y(b) + 0.022, b], [x, y(a) + 0.022, a]);
      rail.quad([x - side * 0.05, y(a) + 0.04, a], [x - side * 0.05, y(b) + 0.04, b], [x - side * 0.05, y(b) + 0.13, b], [x - side * 0.05, y(a) + 0.13, a]);
    }
  }
  group.add(line.mesh(emitter(shared, { color: [1, 0.84, 0.64], level: 1.8, always: 0.03 })), rail.mesh(surface(shared, { tone: [0.03, 0.03, 0.03], gloss: 0.08, rough: 0.1 })));
  // Black rafts hang below the ceiling.
  const rafts = new Parts();
  const raft = (wide - 5.4) / 3;
  const beside = [-raft - 1.2, 0, raft + 1.2];
  for (let z = 6; z < depth - 3; z += 6.2) for (const x of beside) rafts.box(raft, 0.12, 4.6, x, tall - 0.55, z, { round: 0.04, shade: 0.7 });
  group.add(rafts.mesh(surface(shared, { tone: [0.029, 0.028, 0.028], map: "weave", span: 0.5, bump: 0.3 })));
  // Warm light hidden above every raft, so they float.
  const glow = new Parts();
  const tubes = new Parts();
  for (let z = 6; z < depth - 3; z += 6.2) for (const x of beside) {
    const [w, d, y, e] = [raft, 4.6, tall - 0.03, 0.78];
    glow.quad([x - w / 2, y, z - d / 2], [x + w / 2, y, z - d / 2], [x + w / 2 + e, y, z - d / 2 - e], [x - w / 2 - e, y, z - d / 2 - e], [1, 1, 0, 0]);
    glow.quad([x - w / 2, y, z + d / 2], [x + w / 2, y, z + d / 2], [x + w / 2 + e, y, z + d / 2 + e], [x - w / 2 - e, y, z + d / 2 + e], [1, 1, 0, 0]);
    for (const side of [-1, 1]) glow.quad([x + side * w / 2, y, z - d / 2], [x + side * w / 2, y, z + d / 2], [x + side * (w / 2 + e), y, z + d / 2 + e], [x + side * (w / 2 + e), y, z - d / 2 - e], [1, 1, 0, 0]);
    for (const end of [-1, 1]) { tubes.box(w - 0.1, 0.025, 0.03, x, tall - 0.46, z + end * (d / 2 - 0.04)); tubes.box(0.03, 0.025, d - 0.1, x + end * (w / 2 - 0.04), tall - 0.46, z); }
  }
  group.add(tubes.mesh(emitter(shared, { color: [1, 0.74, 0.46], level: 3 })), glow.mesh(wash(shared, { color: [0.72, 0.46, 0.25] }), 4));
  hall.stage({ material: { tone: [0.006, 0.006, 0.006], gloss: 0.12, rough: 0.03 } });
  const lights = hall.downlights({ gap: [(raft + 1.2) / 2, 6.2], reach: raft + 1.3, from: 9.1, power: 3 * tall * tall, extra: fine ? 420 : 120 });
  hall.speakers({ high: tall * 0.56, count: 6 });
  hall.exits();
  hall.projector(fine);
  const seating = new Seating(room, shared, fine);
  hall.finish(seating);
  return { group, seating, lamps: [[0, tall - 4, 13, 0.31 * tall * tall], [0, tall - 4, 26, 0.27 * tall * tall], [0, 7, 7, 30]], lampColor: [1, 0.88, 0.74], ambient: 0.2, ...lights };
}

/* IMAX: black on black, a hall like a shaft with sound panels up to its ceiling. */
function colossus(room, shared, fine) {
  const hall = bones(room, shared, { carpet: { tone: [0.011, 0.011, 0.011] }, trim: [1, 1, 1], edge: [0.09, 0.09, 0.09], panel: { tone: [0.008, 0.008, 0.008] } });
  const { group, wide, tall, depth, half } = hall;
  hall.shell(surface(shared, { tone: [0.004, 0.004, 0.004] }));
  hall.lid(surface(shared, { tone: [0.003, 0.003, 0.003] }));
  hall.screenWall(surface(shared, { tone: [0.0008, 0.0008, 0.0008] }));
  // Panels lean in and out like a folded screen, light slips out between them.
  const step = 3.4;
  const panels = new Parts();
  const slots = new Parts();
  const washes = new Parts();
  for (let index = 0, z = 1.9; z < depth; z += step, index += 1) {
    for (const side of [-1, 1]) {
      for (let y = 0, tier = 0; y < tall; y += 5.2, tier += 1) {
        const out = 0.3 + 0.24 * ((index + tier) % 2);
        panels.box(out, 5.08, step - 0.26, side * (half - out / 2), y + 2.6, z, { round: 0.05, segments: 2, turn: side * 0.028 * ((index % 2) * 2 - 1), shade: (x, high) => 0.6 + 0.4 * Math.min(1, high / 14) });
      }
      const at = z + step / 2;
      if (at > depth - 0.6) continue;
      slots.box(0.03, tall * 0.7, 0.05, side * (half - 0.05), tall * 0.5, at);
      const x = side * (half - 0.56);
      for (const end of [-1, 1]) washes.quad([x, tall * 0.15, at + end * 0.13], [x, tall * 0.15, at + end * 1.5], [x, tall * 0.85, at + end * 1.5], [x, tall * 0.85, at + end * 0.13], [1, 0, 0, 1]);
    }
  }
  group.add(panels.mesh(surface(shared, { tone: [0.0095, 0.0095, 0.0095], map: "weave", span: 0.3, bump: 0.55, sheen: 0.6 })), slots.mesh(emitter(shared, { color: [1, 1, 1], level: 0.8 })), washes.mesh(wash(shared, { color: [0.05, 0.05, 0.05] }), 4));
  // The name in light on both walls, each letter a black box with a glowing face. It
  // goes dark with the house lights, then only the film shines on it.
  const high = 3.4;
  const outline = ({ line, hole }) => {
    const shape = new Shape(line.map(([x, y]) => new Vector2(x - SIGN.wide / 2, y - 0.5)));
    if (hole.length) shape.holes.push(new Path(hole.map(([x, y]) => new Vector2(x - SIGN.wide / 2, y - 0.5))));
    return shape;
  };
  const shapes = SIGN.letters.map(outline);
  const [faces, bodies, lit] = [new Parts(), new Parts(), new Parts()];
  const glow = signGlow(1);
  for (const side of [-1, 1]) {
    const hang = (geometry, off) => geometry.scale(high, high, 1).rotateY(-side * (Math.PI / 2)).translate(side * (half - off), tall * 0.6, depth * 0.44);
    for (const shape of shapes) {
      bodies.add(hang(new ExtrudeGeometry(shape, { depth: 0.34, bevelEnabled: false }), 0.6));
      faces.add(hang(new ShapeGeometry(shape), 0.95));
      lit.add(hang(new ShapeGeometry(shape), 0.96));
    }
    const around = new Mesh(hang(new PlaneGeometry(SIGN.wide + 2, 3), 0.58), aura(shared, { texture: glow, color: [0.62, 0.62, 0.62] }));
    around.renderOrder = 4;
    group.add(around);
  }
  group.add(bodies.mesh(surface(shared, { tone: [0.006, 0.006, 0.006] })), faces.mesh(surface(shared, { tone: [0.07, 0.07, 0.07] })), lit.mesh(wash(shared, { color: [1, 1, 1] }), 4));
  // Long black baffles across the ceiling.
  const baffles = [];
  for (let z = 3; z < depth - 1; z += 1.25) baffles.push(place(0, tall - 0.7, z));
  group.add(instances(new Parts().box(wide - 2, 1.1, 0.12, 0, 0, 0, { round: 0.04, shade: (x, y) => 0.4 + 0.6 * (0.5 - y) }).geometry(), surface(shared, { tone: [0.008, 0.008, 0.008], map: "weave", span: 0.4, sheen: 0.3 }), baffles));
  // Four long lines of white light hang under them and run at the screen.
  const [runs, sheen] = [new Parts(), new Parts()];
  const [from, to, low] = [2.4, depth - 2, tall - 1.34];
  for (const x of [-14, -4.7, 4.7, 14]) {
    runs.box(0.11, 0.05, to - from, x, low, (from + to) / 2);
    for (const side of [-1, 1]) sheen.quad([x, low + 0.06, from], [x + side * 3.4, low + 0.06, from], [x + side * 3.4, low + 0.06, to], [x, low + 0.06, to], [1, 0, 0, 1]);
  }
  group.add(runs.mesh(emitter(shared, { color: [1, 1, 1], level: 3 })), sheen.mesh(wash(shared, { color: [0.085, 0.085, 0.085] }), 4));
  hall.stage({ material: { tone: [0.004, 0.004, 0.004], gloss: 0.12, rough: 0.026 } });
  const lights = hall.downlights({ gap: [5.6, 5.6], reach: 16.9, from: 10, power: 3 * tall * tall, size: 0.12, drop: 1.28 });
  hall.speakers({ high: tall * 0.5, inset: 0.85, count: 6 });
  hall.exits();
  hall.projector(fine);
  const seating = new Seating(room, shared, fine);
  hall.finish(seating);
  return { group, seating, lamps: [[0, 19, 15, 165], [0, 22, 30, 145], [-15, 9, 16, 42], [15, 9, 16, 42]], lampColor: [1, 0.985, 0.965], ambient: 0.05, ...lights };
}

/* Noir: black lacquer that mirrors the film, and ribbons of light along the walls. */
function noir(room, shared, fine) {
  const hall = bones(room, shared, { carpet: { tone: [0.02, 0.018, 0.017] }, trim: [1, 0.6, 0.32], closing: 0.2 });
  const { group, wide, tall, depth, half } = hall;
  const lacquer = { tone: [0.008, 0.0078, 0.0076], map: "plaster", span: 3.6, bump: 0.008, gloss: 0.16, rough: 0.022 };
  hall.shell(surface(shared, { tone: [0.01, 0.01, 0.01] }));
  hall.lid(surface(shared, { tone: [0.006, 0.006, 0.006] }));
  hall.screenWall(surface(shared, { tone: [0.008, 0.008, 0.008], map: "weave", span: 0.4 }));
  const boards = new Parts();
  for (let z = 1.6; z < depth; z += 3.2) for (const side of [-1, 1]) boards.box(0.24, tall, 3.16, side * (half - 0.12), tall / 2, z, { round: 0.018 });
  group.add(boards.mesh(surface(shared, { ...lacquer, tone: [0.013, 0.0115, 0.0105], gloss: 0.03, rough: 0.07 })));
  // The ribbons start low at the back, sweep up and run into the screen wall.
  const ribbons = new Parts();
  const washes = new Parts();
  const curve = (t, k) => { const rake = floorAt(room, room.seats.rows) * Math.max(0, Math.min(1, (t * depth - 6) / (depth - 9))); return 1.5 + rake * 0.8 + k * (1.05 + 0.75 * Math.sin(t * Math.PI * 0.95 + 0.25)) + 0.35 * Math.sin(t * 7.5 + k * 0.9); };
  const cuts = fine ? 96 : 48;
  for (let k = 0; k < 4; k += 1) {
    const thick = 0.026 + 0.012 * (k === 1);
    for (let i = 0; i < cuts; i += 1) {
      const [t0, t1] = [i / cuts, (i + 1) / cuts];
      const [z0, z1] = [0.12 + t0 * (depth - 0.2), 0.12 + t1 * (depth - 0.2)];
      const [y0, y1] = [curve(t0, k), curve(t1, k)];
      for (const side of [-1, 1]) {
        const x = side * (half - 0.262);
        const [a, b, ya, yb] = side < 0 ? [z1, z0, y1, y0] : [z0, z1, y0, y1];
        ribbons.quad([x, ya, a], [x, yb, b], [x, yb + thick, b], [x, ya + thick, a]);
        const soft = 0.42;
        washes.quad([x, ya + thick, a], [x, yb + thick, b], [x, yb + soft, b], [x, ya + soft, a], [1, 1, 0, 0]);
        washes.quad([x, ya - soft, a], [x, yb - soft, b], [x, yb, b], [x, ya, a], [0, 0, 1, 1]);
      }
    }
  }
  group.add(ribbons.mesh(emitter(shared, { color: [1, 0.5, 0.2], level: 2.4, always: 0.012 })), washes.mesh(wash(shared, { color: [0.3, 0.115, 0.036], always: 0.02 }), 4));
  // A ceiling in three steps, light hidden behind every edge.
  const steps = new Parts();
  const coves = new Parts();
  const spill = new Parts();
  [[wide - 6, tall - 0.55], [wide - 14, tall - 1.1]].forEach(([across, y], index) => {
    steps.box(across, 0.24, depth - 6 - index * 4, 0, y, depth / 2 + 1, { round: 0.1, segments: 3, shade: 1 });
    const long = depth - 6.4 - index * 4;
    const above = y + 0.33 - (index ? 0.05 : 0);
    for (const side of [-1, 1]) {
      coves.box(0.04, 0.04, long, side * (across / 2 - 0.25), y + 0.17, depth / 2 + 1);
      spill.quad([side * (across / 2 - 0.1), above, depth / 2 + 1 - long / 2], [side * (across / 2 + 1.9), above, depth / 2 + 1 - long / 2], [side * (across / 2 + 1.9), above, depth / 2 + 1 + long / 2], [side * (across / 2 - 0.1), above, depth / 2 + 1 + long / 2], [1, 0, 0, 1]);
    }
  });
  group.add(steps.mesh(surface(shared, { tone: [0.02, 0.0185, 0.0175], map: "plaster", span: 2 })), coves.mesh(emitter(shared, { color: [1, 0.52, 0.22], level: 3 })), spill.mesh(wash(shared, { color: [0.8, 0.35, 0.13] }), 4));
  // The ribbons of the walls once more overhead, flowing to the screen.
  const [flow, soft] = [new Parts(), new Parts()];
  const [begin, end, under] = [depth / 2 + 1 - (depth - 10) / 2 + 0.3, depth / 2 + 1 + (depth - 10) / 2 - 0.3, tall - 1.235];
  const bend = (t, k) => k * (2.1 + 1.5 * Math.sin(t * Math.PI * 0.9 + 0.3)) + 0.7 * Math.sin(t * 6 + k * 1.1);
  for (let k = -1.5; k <= 1.5; k += 1) for (let i = 0; i < cuts; i += 1) {
    const [t0, t1] = [i / cuts, (i + 1) / cuts];
    const [z0, z1, x0, x1] = [begin + t0 * (end - begin), begin + t1 * (end - begin), bend(t0, k), bend(t1, k)];
    flow.quad([x0 - 0.02, under, z0], [x0 + 0.02, under, z0], [x1 + 0.02, under, z1], [x1 - 0.02, under, z1]);
    for (const side of [-1, 1]) soft.quad([x0, under - 0.004, z0], [x0 + side * 0.55, under - 0.004, z0], [x1 + side * 0.55, under - 0.004, z1], [x1, under - 0.004, z1], [1, 0, 0, 1]);
  }
  group.add(flow.mesh(emitter(shared, { color: [1, 0.5, 0.2], level: 2.4 })), soft.mesh(wash(shared, { color: [0.3, 0.115, 0.036] }), 4));
  hall.stage({ material: { tone: [0.006, 0.0058, 0.0056], gloss: 0.12, rough: 0.022 } });
  const lights = hall.downlights({ gap: [4.6, 4.1], reach: 13.9, from: 8.2, power: 2.8 * tall * tall, size: 0.05 });
  hall.exits();
  hall.projector(fine);
  const seating = new Seating(room, shared, fine);
  hall.finish(seating);
  const lamps = [];
  for (const side of [-1, 1]) for (const z of [7, 16, 25]) lamps.push([side * (half - 1.4), 3 + floorAt(room, Math.max(0, (z - 10) / 2)), z, 14]);
  return { group, seating, lamps, lampColor: [1, 0.7, 0.46], ambient: 0.1, ...lights };
}

/* Palace: a premiere theatre. Red velvet, walnut slats, bronze, a real curtain. */
function palace(room, shared, fine) {
  const hall = bones(room, shared, { carpet: { tone: [0.045, 0.007, 0.009], pattern: 2, mark: [0.1, 0.05, 0.02] }, trim: [1, 0.68, 0.38], edge: [0.3, 0.17, 0.06], closing: 0.075, panel: { tone: [0.1, 0.045, 0.022], map: "wood", span: 0.9, bump: 0.12, gloss: 0.04, rough: 0.13 } });
  const { group, wide, tall, depth, half } = hall;
  const { width, height, bottom } = wallOf(room);
  const walnut = { tone: [0.13, 0.058, 0.028], map: "wood", span: 1.5, bump: 0.12, gloss: 0.035, rough: 0.14 };
  const bronze = surface(shared, { tone: [0.3, 0.165, 0.06], gloss: 0.3, rough: 0.12, sheen: 0.4 });
  hall.shell(surface(shared, { tone: [0.03, 0.013, 0.01], map: "velvet", span: 0.6 }));
  hall.lid(surface(shared, { tone: [0.05, 0.03, 0.02], map: "plaster", span: 2 }));
  hall.screenWall(surface(shared, { tone: [0.012, 0.01, 0.01] }));
  // Walnut slats that swell like a slow wave, with bronze pillars between the bays.
  const slats = [];
  const gap = fine ? 0.21 : 0.42;
  const bay = 5.1;
  for (let z = 2.2; z < depth - 0.1; z += gap) {
    const t = ((z - 2.2) % bay) / bay;
    if (t < 0.075 || t > 0.985) continue;
    const swell = 0.2 + 0.26 * Math.sin(t * Math.PI) ** 0.8;
    for (const side of [-1, 1]) slats.push(place(side * (half - swell / 2), 0, z, 0, [swell, 1, gap / 0.21]));
  }
  const slat = new Parts().box(1, tall - 1.6, 0.13, 0, (tall - 1.6) / 2 + 0.6, 0, { shade: (x, y) => 0.5 + 0.5 * Math.sin(Math.min(1, y / tall + 0.1) * 2.6) }).geometry();
  group.add(instances(slat, surface(shared, { ...walnut, wash: [bay, 2.2 + bay / 2, 2.5, 7.5], rake: rakeOf(room) }), slats));
  const gold = new Parts();
  const wood = new Parts();
  const globes = [];
  const lamps = [];
  for (let z = 2.35, index = 0; z < depth; z += bay, index += 1) {
    for (const side of [-1, 1]) {
      wood.box(0.6, tall, 0.62, side * (half - 0.3), tall / 2, z, { round: 0.04, segments: 2, shade: (x, y) => 0.6 + 0.4 * (y / tall) });
      for (const line of [-0.2, 0, 0.2]) gold.box(0.03, tall - 1.8, 0.035, side * (half - 0.615), tall / 2, z + line, { round: 0.012 });
      const y = 3.4 + floorAt(room, Math.max(0, (z - 9) / room.seats.rowPitch));
      gold.box(0.12, 0.07, 0.4, side * (half - 0.66), y + 0.5, z, { round: 0.02 }).box(0.12, 0.07, 0.4, side * (half - 0.66), y - 0.5, z, { round: 0.02 });
      globes.push([side * (half - 0.74), y, z]);
      if (index % 2 && lamps.length < 4) lamps.push([side * (half - 1.6), y, z, 15]);
    }
  }
  const glass = new Parts();
  globes.forEach(([x, y, z]) => { for (const k of [-0.13, 0, 0.13]) glass.add(new CylinderGeometry(0.035, 0.035, 0.9, 12).translate(x, y, z + k)); });
  group.add(glass.mesh(emitter(shared, { color: [1, 0.62, 0.3], level: 2.6, always: 0.015 })), glowPoints(halo(shared, { color: [0.2, 0.1, 0.04], size: 2.8, always: 0.015 }), globes));
  // The arch around the screen.
  const column = width / 2 + 1.25;
  const top = bottom + height + 0.75;
  for (const side of [-1, 1]) {
    wood.box(half - column + 0.1, tall, 1.1, side * (half + column) / 2, tall / 2, 0.75, { shade: 0.85 });
    for (const line of [0, 0.3, 0.6]) gold.box(0.05, top, 0.06, side * (column + 0.1 + line), top / 2, 1.32, { round: 0.015 });
  }
  wood.box(wide, tall - top, 1.1, 0, (tall + top) / 2, 0.75, { shade: 0.85 });
  for (const line of [0.1, 0.4, 0.7]) gold.box(column * 2 + line * 2, 0.055, 0.06, 0, top + line, 1.32, { round: 0.015 });
  for (let i = -11; i <= 11; i += 1) {
    const long = 0.9 + (i % 2 ? 0 : 0.45);
    gold.add(new RoundedBoxGeometry(0.04, long, 0.05, 1, 0.014).translate(0, long / 2 + 0.42, 0).rotateZ(i * 0.13).translate(0, top + 0.92, 1.33), 1);
  }
  gold.add(new SphereGeometry(0.34, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, top + 0.92, 1.3), 1);
  // Coffered ceiling, each field lit from behind its frame.
  const spill = new Parts();
  const coves = new Parts();
  const across = 4; const deep = Math.max(3, Math.round((depth - 5) / 6.5));
  const [fw, fd] = [(wide - 3) / across, (depth - 5) / deep];
  for (let i = 0; i < across; i += 1) {
    for (let j = 0; j < deep; j += 1) {
      const x = -((across - 1) * fw) / 2 + i * fw;
      const z = 3.8 + (j + 0.5) * fd;
      const [w, d] = [fw - 1.5, fd - 1.5];
      wood.box(w, 0.2, d, x, tall - 0.72, z, { round: 0.06, segments: 2, shade: 0.8 });
      const y = tall - 0.02;
      const e = 1.1;
      spill.quad([x - w / 2, y, z - d / 2], [x + w / 2, y, z - d / 2], [x + w / 2 + e, y, z - d / 2 - e], [x - w / 2 - e, y, z - d / 2 - e], [1, 1, 0, 0]);
      spill.quad([x - w / 2, y, z + d / 2], [x + w / 2, y, z + d / 2], [x + w / 2 + e, y, z + d / 2 + e], [x - w / 2 - e, y, z + d / 2 + e], [1, 1, 0, 0]);
      spill.quad([x - w / 2, y, z - d / 2], [x - w / 2, y, z + d / 2], [x - w / 2 - e, y, z + d / 2 + e], [x - w / 2 - e, y, z - d / 2 - e], [1, 1, 0, 0]);
      spill.quad([x + w / 2, y, z - d / 2], [x + w / 2, y, z + d / 2], [x + w / 2 + e, y, z + d / 2 + e], [x + w / 2 + e, y, z - d / 2 - e], [1, 1, 0, 0]);
      for (const end of [-1, 1]) { coves.box(w - 0.3, 0.05, 0.05, x, tall - 0.58, z + end * (d / 2 - 0.12)); coves.box(0.05, 0.05, d - 0.3, x + end * (w / 2 - 0.12), tall - 0.58, z); }
      gold.box(w + 0.08, 0.05, 0.05, x, tall - 0.8, z - d / 2, { round: 0.015 }).box(w + 0.08, 0.05, 0.05, x, tall - 0.8, z + d / 2, { round: 0.015 });
    }
  }
  group.add(wood.mesh(surface(shared, walnut)), gold.mesh(bronze), coves.mesh(emitter(shared, { color: [1, 0.66, 0.36], level: 2.6 })), spill.mesh(wash(shared, { color: [0.6, 0.32, 0.15] }), 4));
  // One great chandelier: three rings of glass rods in bronze.
  const [rings, rods, sparks] = [new Parts(), new Parts(), []];
  const heart = depth * 0.46;
  [[3.4, 1.7, 60], [2.4, 2.2, 42], [1.4, 2.7, 26]].forEach(([wide_, drop, count]) => {
    const y = tall - drop;
    for (const lift of [0.34, -0.34]) rings.add(new TorusGeometry(wide_, 0.035, 8, 96).rotateX(Math.PI / 2).translate(0, y + lift, heart));
    for (let i = 0; i < count; i += 1) {
      const turn = (i / count) * Math.PI * 2;
      const [x, z] = [Math.cos(turn) * wide_, heart + Math.sin(turn) * wide_];
      rods.add(new CylinderGeometry(0.028, 0.028, 0.62, 8).translate(x, y, z));
      if (i % 3 === 0) sparks.push([x, y, z]);
      if (i % (count / 2) === 0) rings.box(0.018, drop - 0.3, 0.018, x, tall - (drop - 0.3) / 2, z);
    }
  });
  group.add(rings.mesh(bronze), rods.mesh(emitter(shared, { color: [1, 0.72, 0.42], level: 2.8 })), glowPoints(halo(shared, { color: [0.16, 0.09, 0.04], size: 2.6 }), sparks));
  // The curtain is folded in the shader: x runs from the edge to the middle.
  const high = top - 0.85;
  const folds = [-1, 1].map((side) => {
    const sheet = new PlaneGeometry(1, high, fine ? 560 : 260, 4);
    const at = sheet.attributes.position;
    for (let i = 0; i < at.count; i += 1) at.setXYZ(i, at.getX(i) + 0.5, at.getY(i) + high / 2 + 0.85, side);
    return shaded(plain(sheet), (x, y) => 0.5 + 0.5 * Math.min(1, (y - 0.85) / 2.5));
  });
  shared.uCurtainFrom.value.set(column + 0.05, 0.5, 0, 0);
  const curtain = new Mesh(mergeGeometries(folds), surface(shared, { tone: [0.25, 0.013, 0.017], sheen: 0.8, curtain: true }));
  curtain.frustumCulled = false;
  group.add(curtain);
  hall.stage({ material: { ...walnut, tone: [0.05, 0.021, 0.01], span: 2.4, bump: 0.012, gloss: 0.12, rough: 0.04 } });
  const lights = hall.downlights({ gap: [fw / 2, fd / 2], reach: fw * 1.5 + 0.1, from: 3.8 + fd, power: 1.2 * tall * tall, size: 0.05 });
  hall.exits();
  hall.projector(fine);
  const seating = new Seating(room, shared, fine);
  hall.finish(seating);
  lamps.push([0, tall - 4.5, 14, 0.24 * tall * tall], [0, tall - 4, 26, 0.18 * tall * tall]);
  return { group, seating, lamps, lampColor: [1, 0.72, 0.46], ambient: 0.11, ...lights };
}

const BUILDERS = { vilnia, colossus, noir, palace };
export const buildRoom = (room, shared, fine) => BUILDERS[room.id](room, shared, fine);

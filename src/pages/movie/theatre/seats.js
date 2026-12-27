import { BoxGeometry, CylinderGeometry, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, SphereGeometry, TorusGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { seatPosition, seatsPerRow } from "@/pages/movie/theatre/rooms";
import { heights, surface } from "@/pages/movie/theatre/surfaces";
import { cushion, instances, Parts, place, seeded } from "@/pages/movie/theatre/parts";

/*
  The seats, and the people in some of them. Every seat exists twice, once in fine
  detail and once with few corners. The nearest ones are drawn fine, the rest
  simple, and they swap as you move. A seat faces -z, its origin is on the floor.
*/
const fall = (low, high) => (x, y) => low + (1 - low) * Math.min(1, Math.max(0, y / high)) ** 1.3;
const pillow = (t, count) => Math.abs(Math.sin(Math.PI * Math.min(1, Math.max(0, t)) * count));
const placed = (geometry, x, y, z, tilt = 0) => { if (tilt) geometry.rotateX(tilt); return geometry.translate(x, y, z); };

function holder(parts, x, y, z, fine) {
  if (!fine) return;
  parts.add(new CylinderGeometry(0.041, 0.041, 0.006, 20).translate(x, y, z), 0.05);
  parts.add(new TorusGeometry(0.043, 0.0055, 6, 24).rotateX(Math.PI / 2).translate(x, y + 0.003, z), 1.6);
}

// Neighbours share an armrest, so each seat brings its left one and the last
// seat before an aisle one more on the right.
function armrest(fine, x, width) {
  const cloth = new Parts().add(placed(cushion(width, 0.085, 0.58, { cuts: fine ? [6, 5, 12] : [1, 1, 2], round: 0.036 }), x, 0.645, -0.05), 1);
  const frame = new Parts().add(placed(cushion(width * 0.62, 0.5, 0.5, { cuts: fine ? [2, 4, 6] : [1, 1, 1], round: 0.024 }), x, 0.36, -0.01), fall(0.06, 0.7));
  holder(frame, x, 0.692, -0.25, fine);
  return { cloth: cloth.geometry(), frame: frame.geometry() };
}

// The wide armchair of a premium hall: pillows, side wings, padded arms.
function armchair(fine, { width = 0.56, tall = 0.76, rows = 3, upright = 0, deep = 0.024, wing = 0.05, head = 0.03, tilt = 0.2 } = {}) {
  const cuts = fine ? [16, 22, 6] : [4, 6, 1];
  const back = cushion(width, tall, 0.17, { cuts, round: 0.06, press: (p) => {
    const t = p.y / tall + 0.5;
    const s = p.x / width + 0.5;
    if (p.z < 0) {
      const edge = Math.min(1, (1 - Math.abs(p.x) / (width / 2)) * 5);
      p.z -= (upright ? pillow(s, upright) : pillow(t, rows)) * deep * edge;
      p.z -= wing * (Math.abs(p.x) / (width / 2)) ** 5 * Math.min(1, t * 2.4);
      p.z -= head * Math.min(1, Math.max(0, (t - 0.68) * 5)) * edge;
    } else p.z += 0.012 * (1 - (p.x / (width / 2)) ** 2);
    p.x *= 1 - 0.1 * Math.max(0, t - 0.72);
  } });
  const seat = cushion(width - 0.03, 0.17, 0.56, { cuts: fine ? [14, 6, 14] : [3, 1, 4], round: 0.06, press: (p) => {
    if (p.y > 0) p.y += 0.016 * pillow(p.z / 0.56 + 0.5, 2) + 0.012 * (Math.abs(p.x) / (width / 2)) ** 3;
    if (p.z < -0.18) p.y -= (-(p.z + 0.18)) ** 2 * 1.6;
  } });
  const cloth = new Parts().add(placed(back, 0, 0.36 + tall / 2, 0.29, tilt), fall(0.12, 0.92)).add(placed(seat, 0, 0.42, -0.04, 0.07), fall(0.08, 0.5));
  const frame = new Parts();
  // The hard shell behind the back, what you see most of from behind.
  frame.add(placed(cushion(width + 0.012, tall - 0.05, 0.045, { cuts: fine ? [10, 12, 2] : [3, 3, 1], round: 0.021, press: (p) => { p.z += 0.03 * (1 - (p.x / (width / 2)) ** 2) - 0.012; } }), 0, 0.36 + tall / 2 - 0.035, 0.395, tilt), fall(0.1, 1));
  frame.box(width * 0.8, 0.3, 0.42, 0, 0.17, 0.02, { shade: 0.08 });
  return { cloth: cloth.geometry(), frame: frame.geometry() };
}

// A recliner, back tipped, legs up.
function recliner(fine) {
  const { cloth, frame } = armchair(fine, { width: 0.72, tall: 0.82, rows: 4, deep: 0.034, wing: 0.035, head: 0.045, tilt: 0.36 });
  const rest = cushion(0.68, 0.1, 0.5, { cuts: fine ? [10, 2, 10] : [2, 1, 3], round: 0.045, press: (p) => { if (p.y > 0) p.y += 0.018 * pillow(p.z / 0.5 + 0.5, 2); } });
  const legs = new Parts().add(placed(rest, 0, 0.36, -0.55, 0.32), fall(0.16, 0.5));
  legs.list.push(cloth);
  return { cloth: legs.geometry(), frame };
}

const KINDS = {
  vilnia: { arm: 0.13, model: (fine) => armchair(fine), cloth: { tone: [0.031, 0.0295, 0.029], map: "velvet", span: 0.2, bump: 0.4, sheen: 0.7 }, frame: { tone: [0.015, 0.0135, 0.013], map: "weave", span: 0.12, bump: 0.3, sheen: 0.25, gloss: 0.045, rough: 0.13 } },
  colossus: { arm: 0.12, model: (fine) => armchair(fine, { width: 0.57, tall: 0.8, rows: 2, deep: 0.03, wing: 0.065, head: 0.05 }), cloth: { tone: [0.021, 0.021, 0.0214], map: "weave", span: 0.14, bump: 0.5, sheen: 0.7 }, frame: { tone: [0.0095, 0.0095, 0.0098], map: "weave", span: 0.12, bump: 0.3, sheen: 0.2, gloss: 0.03, rough: 0.13 } },
  noir: { arm: 0.29, model: recliner, cloth: { tone: [0.062, 0.038, 0.027], map: "velvet", span: 0.26, bump: 0.3, sheen: 0.55 }, frame: { tone: [0.02, 0.015, 0.012], map: "weave", span: 0.12, bump: 0.3, sheen: 0.2, gloss: 0.045, rough: 0.13 } },
  palace: { arm: 0.105, model: (fine) => armchair(fine, { width: 0.52, tall: 0.72, upright: 5, deep: 0.026, wing: 0, head: 0.012, tilt: 0.17 }), cloth: { tone: [0.105, 0.0055, 0.0085], map: "velvet", span: 0.2, bump: 0.45, sheen: 1.35 }, frame: { tone: [0.075, 0.032, 0.016], map: "wood", span: 0.9, bump: 0.12, gloss: 0.045, rough: 0.13 } },
};

// A head with hair, a neck and shoulders, seen mostly from behind.
const person = () => new Parts()
  .add(new SphereGeometry(0.092, 16, 12).scale(0.8, 1.2, 0.98).translate(0, 1.12, 0.04), (x, y) => 0.45 + 0.55 * Math.min(1, Math.max(0, (y - 1.03) / 0.16)))
  .add(new SphereGeometry(0.1, 18, 14).scale(0.84, 1.12, 0.98).translate(0, 1.15, 0.06), 0.9)
  .add(new CylinderGeometry(0.045, 0.062, 0.16, 12).translate(0, 1.0, 0.07), 0.8)
  .add(new SphereGeometry(0.2, 18, 10).scale(1.12, 0.44, 0.52).translate(0, 0.88, 0.08), 0.8)
  .add(new SphereGeometry(0.2, 14, 9).scale(0.98, 1.4, 0.58).translate(0, 0.68, 0.06), 0.5)
  .geometry();

const NEAR = 64;

export class Seating {
  constructor(room, shared, fine) {
    const random = seeded(room.id.length * 977 + room.seats.rows);
    this.group = new Group();
    this.seats = [];
    for (let row = 0; row < room.seats.rows; row += 1) {
      for (let seat = 1; seat <= seatsPerRow(room); seat += 1) {
        const { x, y, z, turn } = seatPosition(room, { row, seat });
        this.seats.push({ row, seat, x, y, z, matrix: place(x, y, z, turn), odd: random(), far: 0 });
      }
    }
    const { model, cloth, frame, arm } = KINDS[room.id];
    const skins = [surface(shared, { ...cloth, seated: true }), surface(shared, { ...frame, seated: true })];
    const { pitch, perSide, middle } = room.seats;
    const layer = (detail, count) => {
      const seat = model(detail);
      const rest = armrest(detail, -pitch / 2, arm);
      const shapes = { cloth: mergeGeometries([seat.cloth, rest.cloth]), frame: mergeGeometries([seat.frame, rest.frame]) };
      return [shapes.cloth, shapes.frame].map((geometry, index) => {
        const spots = new InstancedBufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage);
        geometry.setAttribute("place", spots);
        const mesh = new InstancedMesh(geometry, skins[index], count);
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        mesh.frustumCulled = false;
        this.group.add(mesh);
        return mesh;
      });
    };
    this.far = layer(false, this.seats.length);
    this.near = fine ? layer(true, Math.min(NEAR, this.seats.length)) : null;
    const ends = this.seats.filter(({ seat }) => [perSide, perSide + middle, perSide * 2 + middle].includes(seat));
    const last = armrest(fine, pitch / 2, arm);
    [last.cloth, last.frame].forEach((geometry, index) => {
      geometry.setAttribute("place", new InstancedBufferAttribute(new Float32Array(ends.flatMap(({ row, seat, odd }) => [row, seat, odd])), 3));
      this.group.add(instances(geometry, skins[index], ends.map(({ matrix }) => matrix)));
    });
    // About one seat in four is taken, only as decoration.
    const guests = this.seats.filter(({ odd }) => odd < 0.4);
    const crowd = person();
    crowd.setAttribute("place", new InstancedBufferAttribute(new Float32Array(guests.flatMap(({ row, seat, odd }) => [row, seat, odd])), 3));
    this.people = instances(crowd, surface(shared, { tone: [0.02, 0.0155, 0.0125], map: "velvet", span: 0.1, bump: 0.5, sheen: 0.3, person: true }), guests.map(({ matrix }) => matrix));
    this.group.add(this.people);
    this.guests = guests;
    // Everything here throws shadows, see engine.js.
    const [bench, guest] = [heights(shared, { seated: true }), heights(shared, { person: true })];
    this.group.children.forEach((mesh) => { mesh.userData.height = mesh === this.people ? guest : bench; });
    // Nearest first. What they cover is then never lit for nothing.
    this.group.children.forEach((mesh) => { mesh.renderOrder = -1; });
    [...this.near || []].forEach((mesh) => { mesh.renderOrder = -2; });
    // Plain boxes to aim at. They are never drawn.
    const box = new BoxGeometry(room.seats.pitch * 0.96, 1.12, Math.min(1.05, room.seats.rowPitch * 0.8)).translate(0, 0.56, 0.05);
    this.targets = instances(box, undefined, this.seats.map(({ matrix }) => matrix));
    this.targets.computeBoundingSphere();
    this.chair = new BoxGeometry(room.seats.pitch * 0.86, 0.94, 0.6).translate(0, 0.47, 0.1);
    this.sort({ x: 0, y: 5, z: 40 });
  }

  // Which seats are close enough to deserve all their detail.
  sort({ x, y, z }) {
    if (this.from && Math.hypot(this.from.x - x, this.from.y - y, this.from.z - z) < 0.6) return;
    this.from = { x, y, z };
    this.seats.forEach((seat) => { seat.far = Math.hypot(seat.x - x, seat.y - y, seat.z - z) + (seat.z > z + 0.6 ? 6 : 0); });
    const order = [...this.seats].sort((a, b) => a.far - b.far);
    const split = this.near ? this.near[0].instanceMatrix.count : 0;
    const fill = (meshes, list) => meshes.forEach((mesh) => {
      const spots = mesh.geometry.attributes.place;
      list.forEach(({ matrix, row, seat, odd }, index) => { mesh.setMatrixAt(index, matrix); spots.setXYZ(index, row, seat, odd); });
      mesh.count = list.length;
      mesh.instanceMatrix.needsUpdate = true; spots.needsUpdate = true;
    });
    if (this.near) fill(this.near, order.slice(0, split));
    fill(this.far, order.slice(split));
  }

  // Seats where a friend sits. The drawn guest there gets up.
  reserve(taken) {
    const busy = new Set(taken.map(({ row, seat }) => `${row}:${seat}`));
    const nobody = new Matrix4().makeScale(0, 0, 0);
    this.guests.forEach(({ row, seat, matrix }, index) => this.people.setMatrixAt(index, busy.has(`${row}:${seat}`) ? nobody : matrix));
    this.people.instanceMatrix.needsUpdate = true;
  }

  pick(raycaster) {
    const [hit] = raycaster.intersectObject(this.targets, false);
    if (!hit) return null;
    const { row, seat } = this.seats[hit.instanceId];
    return { row, seat };
  }
  // How far away the first seat is on this ray.
  // The boxes to aim at are generous, so here they are as big as a chair really is.
  reach(raycaster) {
    const { geometry } = this.targets;
    this.targets.geometry = this.chair;
    const [hit] = raycaster.intersectObject(this.targets, false);
    this.targets.geometry = geometry;
    return hit ? hit.distance : Infinity;
  }
}

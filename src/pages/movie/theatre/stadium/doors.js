import { floorAt, hallDepth, stageOf } from "@/pages/movie/theatre/rooms";

/*
  The exit doors, two at the back of every hall and two beside the screen. All of
  it is plain maths, shared by the hall that draws them and by what is behind them.

  A door has its own directions: x runs along it, y up from its floor, and z
  points into the hall. Behind the door z is below zero.
*/
export const PASSAGE = 14;
// The field lies this far below the door's floor.
export const FIELD = -10;
// The big screen: its width and height, how high its middle hangs, how far away it is.
export const SCREEN = { width: 84, height: 47.25, middle: 21.6, z: -146 };
export const BOWL = { z: -86, narrow: 12 };
export const DANCER = { x: 0, y: -6.5, z: -112 };

export function doorsOf(room) {
  const { width } = room.room;
  const half = width / 2;
  const back = { y: floorAt(room, room.seats.rows), z: hallDepth(room) - 0.05, yaw: Math.PI, width: 1.7, height: 2.3 };
  // In Palace a pillar stands beside the screen, so the doors are one bay further.
  const palace = room.id === "palace";
  const front = { y: palace ? 0 : Math.min(stageOf(room), 0.02), z: palace ? 5.5 : 2.32, width: 1.6, height: 2.4 };
  const wall = half - (palace ? 0.62 : 0.42);
  return [
    { ...back, id: 0, x: -(half - 2.6) },
    { ...back, id: 1, x: half - 2.6 },
    { ...front, id: 2, x: -wall, yaw: Math.PI / 2 },
    { ...front, id: 3, x: wall, yaw: -Math.PI / 2 },
  ];
}

export function toDoor(door, { x, y, z }) {
  const [sin, cos] = [Math.sin(door.yaw), Math.cos(door.yaw)];
  const [dx, dz] = [x - door.x, z - door.z];
  return { x: dx * cos - dz * sin, y: y - door.y, z: dx * sin + dz * cos };
}
export function toHall(door, { x, y, z }) {
  const [sin, cos] = [Math.sin(door.yaw), Math.cos(door.yaw)];
  return { x: door.x + x * cos + z * sin, y: door.y + y, z: door.z - x * sin + z * cos };
}

// The door a ray meets, and how far along the ray. Its sign counts as well.
const SPARE = 0.22;
export function doorAt(doors, origin, direction) {
  let best = null;
  for (const door of doors) {
    const from = toDoor(door, origin);
    const to = toDoor(door, { x: origin.x + direction.x, y: origin.y + direction.y, z: origin.z + direction.z });
    const way = to.z - from.z;
    if (from.z <= 0 || way > -0.0001) continue;
    const far = -from.z / way;
    const [x, y] = [from.x + (to.x - from.x) * far, from.y + (to.y - from.y) * far];
    if (Math.abs(x) > door.width / 2 + SPARE || y < -0.1 || y > door.height + 0.55) continue;
    if (!best || far < best.far) best = { door, far };
  }
  return best;
}

export function nearest(doors, at) {
  let best = null;
  for (const door of doors) {
    const { x, y, z } = toDoor(door, at);
    const far = Math.hypot(x, y - door.height / 2, z);
    if (!best || far < best.far) best = { door, far };
  }
  return best;
}

const between = (low, high, value) => Math.max(low, Math.min(high, value));

// How high the seats behind the door climb, "out" metres from the middle of the
// field along its long side.
export function standAt(out) {
  if (out < 58) return FIELD;
  if (out < 78) return -8 + ((out - 58) / 20) * 11.3;
  return out < 82 ? 8 : 8 + ((out - 82) / 38) * 26;
}

/*
  Where you can fly behind the door: through the passage, then anywhere over the
  crowd, below the roof and not into the big screen or the dancer.
*/
export function keepOutside({ x, y, z }) {
  if (z > -PASSAGE) {
    // Out in the open there is a stand on both sides of the passage's mouth.
    return { x: between(-0.75, 0.75, x), y: between(0.7, 2.1, y), z };
  }
  let out = Math.hypot(x * ((BOWL.narrow + 90) / 90), z - BOWL.z);
  const spot = { x, y, z: Math.max(SCREEN.z + 9, z) };
  if (out > 104) { spot.x *= 104 / out; spot.z = BOWL.z + (spot.z - BOWL.z) * (104 / out); out = 104; }
  // Right in front of the mouth you may come in low.
  const lane = z > -34 ? between(0, 1, (6.5 - Math.abs(x)) / 4) : 0;
  const over = spot.z < -103 && Math.abs(spot.x) < 40 ? DANCER.y + 1.6 : standAt(out) + 3.2;
  const low = over + (standAt(out - 1.5) + 0.9 - over) * lane;
  spot.y = between(low, 42, y);
  const [dx, dz] = [spot.x - DANCER.x, spot.z - DANCER.z];
  const close = Math.hypot(dx, dz) || 1;
  if (close < 6 && spot.y < 9) { spot.x = DANCER.x + (dx / close) * 6; spot.z = DANCER.z + (dz / close) * 6; }
  return spot;
}

/*
  One step near the door. "keep" is where the hall itself would let you go. An
  open door pulls you gently into its middle when you push towards it, so nobody
  has to aim for a gap of one and a half metres.
*/
export function passDoor(door, from, to, keep, open, delta) {
  const [a, b] = [toDoor(door, from), toDoor(door, to)];
  const ease = 1 - Math.exp(-delta * 9);
  if (a.z >= 0) {
    const inFront = open && Math.abs(b.x) < 1.9 && b.z < 2.6 && b.y < 3.4;
    if (!inFront) return keep;
    const inside = toDoor(door, keep);
    if (b.z < a.z) {
      inside.x += (between(-0.45, 0.45, inside.x) - inside.x) * ease;
      inside.y += (between(1.1, 1.8, inside.y) - inside.y) * ease;
    }
    const fits = Math.abs(inside.x) < door.width / 2 - 0.12 && inside.y > 0.5 && inside.y < door.height - 0.2;
    if (fits) inside.z = b.z;
    return toHall(door, inside);
  }
  // Behind the door.
  if (a.z < -PASSAGE && b.z >= -PASSAGE) {
    const fits = Math.abs(b.x) < 1.1 && b.y > 0.3 && b.y < 2.5;
    if (!fits) b.z = -PASSAGE - 0.01;
  }
  if (a.z < -PASSAGE && a.z > -PASSAGE - 9 && b.z > a.z && Math.abs(b.x) < 7 && b.y < 8) {
    b.x += (between(-0.6, 0.6, b.x) - b.x) * ease * 0.7;
    b.y += (between(1.2, 1.9, b.y) - b.y) * ease * 0.7;
    // Not into the wall beside the mouth.
    if (b.z > -PASSAGE - 2 && (Math.abs(b.x) > 1.1 || b.y > 2.4)) b.z = Math.min(b.z, Math.max(a.z, -PASSAGE - 1));
    return toHall(door, b.z > -PASSAGE ? keepOutside(b) : { ...b, y: Math.max(0.8, b.y) });
  }
  if (b.z > -0.3 && !open) b.z = Math.min(b.z, -0.5);
  return toHall(door, b.z >= 0 ? { x: between(-0.6, 0.6, b.x), y: between(0.7, 2, b.y), z: b.z } : keepOutside(b));
}

/*
  Friends tell each other where they fly in metres of the hall, and the server
  cuts that to a box of 120 by 60 by 120. No hall is taller than 26 metres, so the
  upper half of the box is free to mean "behind the door".
*/
const ABOVE = 31;
export const tell = (at) => [at.x / 2, ABOVE + (at.y + 12) / 4, -at.z / 2].map((value) => Number(value.toFixed(2)));
export const isBehind = (at) => Boolean(at) && at[1] >= ABOVE;
export const heard = ([x, y, z]) => ({ x: x * 2, y: (y - ABOVE) * 4 - 12, z: -z * 2 });

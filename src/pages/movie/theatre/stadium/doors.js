import { floorAt, hallDepth, stageOf } from "@/pages/movie/theatre/rooms";

/*
  The exit doors, two at the back of every hall and two beside the screen. All of
  it is plain maths, shared by the hall that draws them and by what is behind them.

  A door has its own directions: x runs along it, y up from its floor, and z
  points into the hall. Behind the door z is below zero.
*/
export const PASSAGE = 49;
// The last part of the passage is wide and high, and ends at a curtain.
export const LOBBY = 14;
export const CURTAIN = PASSAGE - 1.2;
/*
  The stadium has a measure of its own: one of its steps is this many metres. All
  numbers below are in steps, everything about you and the passage is in metres.
*/
export const GRAND = 3.5;
// The field lies this far below the door's floor.
export const FIELD = -10;
// The big screen: its width and height, how high its middle hangs, how far away it is.
export const SCREEN = { width: 62, height: 34.875, middle: 18.6, z: -198 };
// The arena is an oval, much longer than it is wide. "ringAt" is how far out you are in it.
export const BOWL = { z: -122, narrow: 90 / 102, long: 1.5 };
export const ringAt = (x, z) => Math.hypot(x / BOWL.narrow, (z - BOWL.z) / BOWL.long);
export const DANCER = { x: 0, y: -6.5, z: -164 };
// Where the edge of the stage is.
export const EDGE = DANCER.z - 6;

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
    // The passage opens like a funnel into the wide part.
    const wide = between(0, 1, (LOBBY - PASSAGE - z) / 3);
    const side = 0.75 + 3.1 * wide;
    return { x: between(-side, side, x), y: between(0.7, 2.1 + 5.6 * wide, y), z };
  }
  const spot = { x: x / GRAND, y: y / GRAND, z: Math.max(SCREEN.z + 6, z / GRAND) };
  let out = ringAt(spot.x, spot.z);
  if (out > 104) { spot.x *= 104 / out; spot.z = BOWL.z + (spot.z - BOWL.z) * (104 / out); out = 104; }
  // Right in front of the mouth you may come in low.
  const lane = spot.z > -26 ? between(0, 1, (4 - Math.abs(spot.x)) / 2) : 0;
  const over = spot.z < DANCER.z + 9 && Math.abs(spot.x) < 40 ? DANCER.y + 0.9 : standAt(out) + 1.1;
  const low = over + (standAt(out - 1.5) + 0.7 - over) * lane;
  spot.y = between(low, 42, spot.y);
  const [dx, dz] = [spot.x - DANCER.x, spot.z - DANCER.z];
  const close = Math.hypot(dx, dz) || 1;
  if (close < 6 && spot.y < 8) { spot.x = DANCER.x + (dx / close) * 6; spot.z = DANCER.z + (dz / close) * 6; }
  return { x: spot.x * GRAND, y: spot.y * GRAND, z: Math.min(spot.z * GRAND, -PASSAGE - 0.001) };
}

/*
  What a thrown thing meets out there, in steps: the floor below it, and the
  things on the stage that can be hit.
*/
export function floorBelow({ x, z }) {
  if (z > -PASSAGE / GRAND) return 0;
  const stage = (Math.abs(x) < 38 && z < EDGE) || Math.hypot(x - DANCER.x, z - DANCER.z) < 9 || (Math.abs(x) < 4.5 && z < DANCER.z);
  if (stage) return DANCER.y;
  // On the crowd's hands, not on the ground.
  return standAt(ringAt(x, z)) + 0.5;
}
export const DUCKS = [-33, 33].map((x) => ({ x, z: DANCER.z - 21 }));
export function struck({ x, y, z }) {
  if (y > DANCER.y && y < DANCER.y + 11.6 && Math.hypot(x - DANCER.x, z - DANCER.z) < 2.3) return "dancer";
  const duck = DUCKS.findIndex((at) => y < DANCER.y + 9.5 && Math.hypot(x - at.x, z - at.z) < 4.2);
  return duck < 0 ? null : `duck${duck}`;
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
  if (a.z < -PASSAGE && a.z > -PASSAGE - 26 && b.z > a.z && Math.abs(b.x) < 16 && b.y < 20) {
    b.x += (between(-2.6, 2.6, b.x) - b.x) * ease * 0.7;
    b.y += (between(1.4, 6, b.y) - b.y) * ease * 0.7;
    // Not into the wall beside the mouth.
    if (b.z > -PASSAGE - 2 && (Math.abs(b.x) > 3.9 || b.y > 8)) b.z = Math.min(b.z, Math.max(a.z, -PASSAGE - 1));
    return toHall(door, keepOutside(b));
  }
  if (a.z < -PASSAGE && b.z >= -PASSAGE && (Math.abs(b.x) > 3.9 || b.y > 8)) b.z = -PASSAGE - 0.01;
  if (b.z > -0.3 && !open) b.z = Math.min(b.z, -0.5);
  return toHall(door, b.z >= 0 ? { x: between(-0.6, 0.6, b.x), y: between(0.7, 2, b.y), z: b.z } : keepOutside(b));
}

/*
  Friends tell each other where they fly in metres of the hall, and the server
  cuts that to a box of 120 by 60 by 120. No hall is taller than 26 metres, so the
  upper half of the box is free to mean "behind the door".
*/
const ABOVE = 31;
export const tell = (at) => [at.x / 6, ABOVE + (at.y + 40) / 7, -at.z / 6].map((value) => Number(value.toFixed(2)));
export const isBehind = (at) => Boolean(at) && at[1] >= ABOVE;
export const heard = ([x, y, z]) => ({ x: x * 6, y: (y - ABOVE) * 7 - 40, z: -z * 6 });

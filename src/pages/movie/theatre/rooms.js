/*
  The four halls, in metres. The screen hangs at z = 0 and faces +z, the seats
  climb away from it, x runs to the right as you look at the screen.

  Every screen is as wide as its hall allows. The sizes come from the largest ever
  built: IMAX is 38.8 m wide like the one in Leonberg, the largest permanent
  cinema screen there is, and here it is 1.43:1 tall on top of that.
  The first hall is Auto: its screen takes the film's own shape or the one you
  pick, and the hall grows as tall as that needs. The other walls never change,
  a picked shape only changes the picture on them.

  "air" is the wall left above the screen. "glow" is how strongly a film lights
  the hall once your eyes are used to the dark.
  Everything here is plain maths, shared by the 3D hall, the seat map and the
  film frame, so all three always agree on where things are.
*/
const EYE = 1.18;
const HEAD_ROOM = 0.34;

// The hall for a screen of this shape. "key" tells two builds of one hall apart.
function cutTo(room, aspect) {
  const { width, bottom } = room.screen;
  const height = width / (aspect);
  return { ...room, aspect, key: `${room.id}:${height.toFixed(1)}`, screen: { width, height, bottom }, room: { ...room.room, height: bottom + height + room.air } };
}

export const ROOMS = [
  {
    id: "vilnia",
    name: "Vilnia",
    line: "Black velvet, a ceiling of stars",
    own: true,
    aspect: 1.9,
    screen: { width: 34, bottom: 0.9 },
    room: { width: 36, back: 3.6 },
    air: 2.8,
    seats: { rows: 14, perSide: 10, middle: 20, pitch: 0.7, aisle: 1.4, first: 10.8, rowPitch: 1.32, rise: 0.44, curve: 0.0095 },
    best: { row: 8, seat: 20 },
    price: 14,
    glow: 9,
  },
  {
    // Links and shared showings know it by its first name.
    id: "colossus",
    name: "IMAX",
    line: "As wide as the largest screen ever built",
    aspect: 1.43,
    fixed: 1.43,
    screen: { width: 38.8, bottom: 0.9 },
    room: { width: 41.6, back: 3.8 },
    air: 2.6,
    seats: { rows: 16, perSide: 12, middle: 20, pitch: 0.7, aisle: 1.45, first: 11.2, rowPitch: 1.36, rise: 0.66, curve: 0.008 },
    best: { row: 10, seat: 22 },
    price: 17,
    glow: 7,
  },
  {
    id: "noir",
    name: "Noir",
    line: "Recliners, ribbons of light",
    aspect: 2.39,
    screen: { width: 32, bottom: 1.2 },
    room: { width: 34, back: 3.4 },
    air: 2.8,
    seats: { rows: 9, perSide: 5, middle: 12, pitch: 1.02, aisle: 1.5, first: 10.4, rowPitch: 2.1, rise: 0.56, curve: 0.0095 },
    best: { row: 4, seat: 11 },
    price: 19,
    glow: 11,
  },
  {
    id: "palace",
    name: "Palace",
    line: "Red velvet, walnut and bronze",
    aspect: 1.85,
    screen: { width: 29, bottom: 1.9 },
    room: { width: 34.6, back: 3.8 },
    air: 4.2,
    seats: { rows: 15, perSide: 9, middle: 20, pitch: 0.66, aisle: 1.4, first: 11, rowPitch: 1.2, rise: 0.4, curve: 0.01 },
    best: { row: 8, seat: 19 },
    price: 12,
    glow: 8,
  },
].map((room) => cutTo(room, room.aspect));

// How high the polished floor in front of the screen lies.
export const stageOf = (room) => (room.id === "palace" ? 0.85 : 0.02);

// The projection booth behind the back wall, high above the last row. "high" is where the
// projector looks out, "open" the window you can fly through.
const UNDER = { vilnia: 3.4, colossus: 6, noir: 2.3, palace: 3.6 };
// What a hall is run with: the big IMAX machines, today's digital projectors, or 35 mm film.
const RUNS = { vilnia: "digital", colossus: "imax", noir: "digital", palace: "film" };
export function boothOf(room) {
  const [high, near] = [room.room.height - UNDER[room.id], hallDepth(room)];
  const kind = RUNS[room.id];
  const imax = kind === "imax";
  const floor = high - 1.75;
  const [half, far, top] = imax ? [8.2, near + 11.5, high + 3.3] : [6, near + 8.4, high + 1.75];
  const open = imax ? { half: 5.3, low: high - 1.68, high: high + 1.7 } : { half: 4.5, low: high - 1.6, high: high + 0.95 };
  // Where the machines, the stacks of film, the cabinets along the walls and the desk stand.
  const machines = imax ? [-3.7, 3.7] : [-3.35, 3.35];
  const towers = imax ? [[-6.35, near + 6.6], [6.35, near + 6.6]] : [];
  const sides = { imax: [], digital: [[-half + 0.48, near + 4.6, 0.78, 1.3], [half - 0.48, near + 4.6, 0.78, 1.3]], film: [[-half + 0.5, near + 4.7, 0.8, 1.35]] }[kind];
  return { high, near, far, half, floor, top, open, kind, imax, machines, towers, sides, desk: { z: near + 1.8, across: 2.55, deep: 0.8, top: floor + 0.74 } };
}
export const boothView = (room, close = false, tall = false) => { const { high, near } = boothOf(room); return { x: 0, y: high + 0.38, z: near + (tall ? 5.3 : close ? 3.3 : 6.2), yaw: 0, pitch: tall ? -0.44 : close ? -0.5 : -0.26 }; };

export function inBooth(room, { x, y, z }, from) {
  const { near, far, half, floor, top, open, imax, machines, towers, sides, desk } = boothOf(room);
  const wall = near + 0.5;
  const through = (at) => Math.abs(at.x) < open.half - 0.2 && at.y > open.low + 0.15 && at.y < open.high - 0.15;
  if (z <= near - 0.8 || (from.z < wall && !through(from))) return null;
  if (z < wall && !through({ x, y })) {
    if (from.z >= wall) z = wall;
    else return { x: Math.max(-open.half + 0.21, Math.min(open.half - 0.21, x)), y: Math.max(open.low + 0.16, Math.min(open.high - 0.16, y)), z };
  }
  // Around the machines and the film, not through them.
  const size = imax ? [1.05, 1.9] : [0.75, 1.35];
  const blocks = [...machines.map((at) => [at, near + 0.45 + size[1], ...size]), ...towers.map(([at, deep]) => [at, deep, 1.3, 1.3]), ...sides];
  for (const [bx, bz, wide, deep] of blocks) {
    if (Math.abs(x - bx) >= wide || Math.abs(z - bz) >= deep) continue;
    if (Math.abs(from.x - bx) >= wide - 0.001) x = bx + Math.sign(from.x - bx) * wide;
    else if (Math.abs(from.z - bz) >= deep - 0.001) z = bz + Math.sign(from.z - bz) * deep;
    else x = from.x + (from.x < bx ? -0.09 : 0.09);
  }
  // You walk up to the desk and stop there. Only from higher up the way leads over it, and
  // whoever comes in through the window gets across.
  const edge = desk.z + 0.95 + Math.max(0, Math.abs(x) - 1.25) * 0.62;
  if (Math.abs(x) < desk.across + 0.4 && from.z >= edge - 0.12 && z < edge && y < open.high - 0.3) z = edge;
  // Over the desk, never into it.
  const over = Math.abs(x) < desk.across && Math.abs(z - desk.z) < desk.deep ? desk.top + 0.3 : floor + 0.8;
  return { x: Math.max(-half + 0.6, Math.min(half - 0.7, x)), y: Math.max(over, Math.min(top - 0.4, y)), z: Math.min(far - 0.7, z) };
}

/*
  Where you can fly: inside the walls, in front of the screen and above the rows, which
  climb underneath you. With "from", where you are now, also into the booth and back.
*/
export function keepInside(room, { x, y, z }, from) {
  const booth = from && inBooth(room, { x, y, z }, from);
  if (booth) return booth;
  const { width, height } = room.room;
  const side = width / 2 - 1.2;
  const inside = { x: Math.max(-side, Math.min(side, x)), z: Math.max(1.4, Math.min(hallDepth(room) - 0.8, z)) };
  const row = Math.min(room.seats.rows, (inside.z + room.seats.curve * inside.x * inside.x - room.seats.first) / room.seats.rowPitch + 0.5);
  const low = Math.max(stageOf(room) + 0.5, floorAt(room, row) + 0.7);
  return { ...inside, y: Math.max(low, Math.min(height - 1, y)) };
}

// The shapes films are made in.
const FORMATS = [1.33, 1.66, 1.78, 1.85, 2, 2.2, 2.39];
export const nearestFormat = (shape) => FORMATS.reduce((best, format) => (Math.abs(format - shape) < Math.abs(best - shape) ? format : best));
// Only the first hall cuts its screen: to the film, or to a shape picked by hand.
// Everywhere else the wall stays as it is and only the picture on it changes.
export function fitRoom(room, shape, cut = 0) {
  if (room.own && cut) return cutTo(room, cut);
  return room.own && shape ? { ...cutTo(room, nearestFormat(shape)), fitted: true } : room;
}
export const ratioText = (room) => `${room.aspect.toFixed(2)}:1`;

export const roomById = (id) => ROOMS.find((room) => room.id === id) || ROOMS[0];
export const hallDepth = (room) => rowZ(room, room.seats.rows) + room.room.back;
export const seatsTotal = (room) => room.seats.rows * seatsPerRow(room);
export const rowLetter = (row) => String.fromCharCode(65 + row);
export const seatsPerRow = ({ seats }) => seats.middle + seats.perSide * 2;

export function screenOf(room) {
  const { width: most, height: high, bottom } = room.screen;
  const width = Math.min(most, high * room.aspect);
  const height = width / room.aspect;
  // Every shape stands on the same line, right above the floor that mirrors it.
  return { width, height, bottom, middle: bottom + height / 2 };
}
// The opening in the wall.
export const wallOf = ({ screen: { width, height, bottom } }) => ({ width, height, bottom, middle: bottom + height / 2 });

// How far the polished floor reaches from the screen: up to the first row, never under it.
export const polishedTo = (room) => (room.id === "palace" ? 4.8 : Math.min(rowZ(room, 0, seatX(room, 1)) - 1.5, 7.4));

// Seats are counted from 1 on the left, as you face the screen.
export function clampSeat(room, seat) {
  const whole = (value, fallback) => (Number.isFinite(Number(value)) ? Math.round(Number(value)) : fallback);
  return {
    row: Math.max(0, Math.min(room.seats.rows - 1, whole(seat?.row, room.best.row))),
    seat: Math.max(1, Math.min(seatsPerRow(room), whole(seat?.seat, room.best.seat))),
  };
}

export function seatX(room, seat) {
  const { middle, perSide, pitch, aisle } = room.seats;
  const x = (seat - (seatsPerRow(room) + 1) / 2) * pitch;
  if (seat <= perSide) return x - aisle;
  return seat > perSide + middle ? x + aisle : x;
}

export const floorAt = (room, row) => Math.max(0, row) * room.seats.rise;
// Rows bend around the screen, so the ends sit a little closer to it.
export const rowZ = (room, row, x = 0) => room.seats.first + row * room.seats.rowPitch - room.seats.curve * x * x;

export function seatPosition(room, choice) {
  const { row, seat } = clampSeat(room, choice);
  const x = seatX(room, seat);
  return { x, y: floorAt(room, row), z: rowZ(room, row, x), turn: Math.atan(2 * room.seats.curve * x) };
}

export function eyeOf(room, choice, { standing = false } = {}) {
  const { x, y, z } = seatPosition(room, choice);
  return { x, y: y + EYE + (standing ? HEAD_ROOM : 0), z: z + 0.12 };
}

// Where to look: yaw to the left is positive, pitch up is positive, as in WebGL.
export function aimAt(eye, target) {
  const dx = target.x - eye.x;
  const dy = target.y - eye.y;
  const dz = target.z - eye.z;
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}

// How much of your sideways view the screen takes up, measured between its two
// edges at eye height, and how far away its middle is.
export function viewFrom(room, choice) {
  const eye = eyeOf(room, choice);
  const { width, middle } = screenOf(room);
  const angle = Math.atan2(width / 2 - eye.x, eye.z) + Math.atan2(width / 2 + eye.x, eye.z);
  return { degrees: Math.round((angle * 180) / Math.PI), metres: Math.round(Math.hypot(eye.x, eye.y - middle, eye.z)) };
}

const tangent = (degrees) => Math.tan((degrees * Math.PI) / 360);

/*
  The camera for one seat, as a person sits there. You turn your head to the
  middle of what you see of the screen, so from the side it runs away from you
  as it really does. From a good seat your head stays level and the screen stays
  a clean rectangle. Further forward than that you start to look up, and the
  screen towers over you.

  The lens shows the whole screen with a little room around it, but it never
  gets wider than a person can take in at once ("most" up and down, "wide"
  across), so a seat too close is too close: you look around to see it all.
  "lift" moves the picture up, as a share of half the window, to leave space
  for controls.
*/
const LEVEL = 0.3;
export function seatView(room, choice, aspect, { base = 46, most = 96, wide = 98, margin = 1.08, lift = 0.05, standing = false, on = null } = {}) {
  const eye = eyeOf(room, choice, { standing });
  // "on" is the film itself. In front of a giant wall you look at that, not at all of the wall.
  const { width, height, bottom, middle } = on ? { ...on, bottom: on.middle - on.height / 2 } : screenOf(room);
  const yaw = (Math.atan2(width / 2 + eye.x, eye.z) - Math.atan2(width / 2 - eye.x, eye.z)) / 2;
  const pitch = Math.max(0, aimAt(eye, { x: 0, y: middle, z: 0 }).pitch - LEVEL);
  const sides = [];
  const ups = [];
  for (const x of [-width / 2, width / 2]) {
    for (const y of [bottom, bottom + height]) {
      const dx = x - eye.x;
      const dy = y - eye.y;
      const side = dx * Math.cos(yaw) + eye.z * Math.sin(yaw);
      const ahead = eye.z * Math.cos(yaw) - dx * Math.sin(yaw);
      const forward = Math.max(0.05, ahead * Math.cos(pitch) + dy * Math.sin(pitch));
      sides.push(side / forward);
      ups.push((dy * Math.cos(pitch) - ahead * Math.sin(pitch)) / forward);
    }
  }
  const [left, right, low, high] = [Math.min(...sides), Math.max(...sides), Math.min(...ups), Math.max(...ups)];
  const need = Math.max(tangent(base), ((right - left) / 2 / aspect) * (aspect < 1 ? 1.03 : margin), ((high - low) / 2) * (margin + Math.abs(lift)));
  const half = Math.min(tangent(most), tangent(wide) / aspect, need);
  return { eye, yaw, pitch, lens: (Math.atan(half) * 360) / Math.PI, shiftX: (left + right) / 2, shiftY: (low + high) / 2 - lift * half };
}

// The largest piece of the screen with the window's own shape.
export function windowOf(screen, aspect) {
  const width = Math.min(screen.width, screen.height * aspect);
  return { ...screen, width, height: width / aspect };
}

// The plain view with the room switched off: straight ahead, screen edge to edge.
export function flatView(room, aspect, open) {
  const { middle } = open.middle ? open : screenOf(room);
  const lens = 30;
  const distance = Math.max(open.height / 2, open.width / 2 / aspect) / tangent(lens);
  return { eye: { x: 0, y: middle, z: distance }, yaw: 0, pitch: 0, lens, shiftX: 0, shiftY: 0 };
}

// The nearest seat to a point on the map, given in metres.
export function seatNear(room, x, z) {
  let best = { row: 0, seat: 1, gap: Infinity };
  for (let row = 0; row < room.seats.rows; row += 1) {
    for (let seat = 1; seat <= seatsPerRow(room); seat += 1) {
      const sx = seatX(room, seat);
      const gap = Math.hypot(sx - x, rowZ(room, row, sx) - z);
      if (gap < best.gap) best = { row, seat, gap };
    }
  }
  return { row: best.row, seat: best.seat };
}

export const seatName = ({ row, seat }) => `Row ${rowLetter(row)}, seat ${seat}`;

/*
  Ticket prices, for the feel of it. Nothing is ever charged, and the page says so.
  The best third of the hall costs a little more, the edges and front a little less.
*/
export function priceOf(room, choice) {
  const { row, seat } = clampSeat(room, choice);
  const across = Math.abs(seatX(room, seat)) / Math.abs(seatX(room, 1));
  const deep = Math.abs(row - room.best.row) / room.seats.rows;
  const good = across * 0.9 + deep * 1.5;
  return room.price + (good < 0.42 ? 3 : good < 0.85 ? 0 : -3);
}

/*
  Standing at the top of the hall, above the last row, looking down over the seats
  to the screen. "fly" goes from 0 (the back) to 1 (over the front rows).
*/
export function overview(room, aspect, fly = 0) {
  const { rows } = room.seats;
  const { width, height, bottom, middle } = screenOf(room);
  const tall = aspect < 1;
  // You stand among the rows, not behind them, so the screen towers over you.
  const back = (hallDepth(room) - 0.9) * (tall ? 0.96 : 0.9);
  const top = floorAt(room, Math.min(rows, Math.ceil((back - room.seats.first) / room.seats.rowPitch) + 1));
  const eye = { x: 0, y: top + 3 - fly * (top + 1.2 - 1.8), z: back + (7 - back) * fly };
  // From the top of the screen down to a row a little ahead of you.
  const high = Math.atan2(bottom + height * (tall ? 1.12 : 1.16) - eye.y, eye.z);
  const low = -(tall ? 0.72 : 0.58) * (1 - fly) + Math.atan2(bottom - eye.y, eye.z) * fly;
  const across = Math.atan((width * (tall ? 0.53 : 0.62)) / eye.z / aspect);
  const half = Math.min(tall ? 0.86 : 0.74, Math.max((high - low) / 2, across));
  const pitch = (high + low) / 2 + fly * Math.atan2(middle - eye.y, eye.z) * 0.3;
  // How far the picture may slide up to leave room for the words below.
  const edge = Math.tan(Math.atan2(bottom + height - eye.y, eye.z) - pitch) / Math.tan(half);
  return { eye, yaw: 0, pitch, lens: (half * 360) / Math.PI, spare: Math.min(0.3, Math.max(0, 0.84 - edge)) };
}

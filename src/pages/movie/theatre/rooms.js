/*
  The four halls, in metres. The screen hangs at z = 0 and faces +z, the seats
  climb away from it, x runs to the right as you look at the screen.

  "screen" is the largest opening in the wall. The screen itself takes its shape
  inside it, and can change it while you sit there, as masking does in a cinema.
  The first hall is Auto: its screen takes the film's own shape.
  Names are invented, sizes are not: Colossus follows the largest film screens
  ever built (about 35 by 24 m, wall to wall and floor to ceiling), Vilnia the biggest hall in Lithuania (long curved rows of
  black velvet, a black ceiling full of pinpoint lights), Noir the blacked-out
  premium halls with light running along the walls, and Palace the grand
  premiere theatres in red velvet and walnut.

  "glow" is how strongly a film lights the hall once your eyes are used to the dark.
  Everything here is plain maths, shared by the 3D hall, the seat map and the
  film frame, so all three always agree on where things are.
*/
const EYE = 1.18;
const HEAD_ROOM = 0.34;

export const ROOMS = [
  {
    id: "vilnia",
    name: "Vilnia",
    line: "Black velvet, a ceiling of stars",
    own: true,
    aspect: 1.9,
    screen: { width: 28, height: 14.5, bottom: 0.9 },
    room: { width: 30, height: 16.4, back: 3.4 },
    seats: { rows: 13, perSide: 8, middle: 16, pitch: 0.7, aisle: 1.35, first: 8.8, rowPitch: 1.3, rise: 0.42, curve: 0.013 },
    best: { row: 7, seat: 16 },
    price: 14,
    glow: 10,
  },
  {
    id: "colossus",
    name: "Colossus",
    line: "Giant screen, eight floors tall",
    aspect: 1.43,
    screen: { width: 34.6, height: 24.2, bottom: 0.9 },
    room: { width: 37, height: 26, back: 3.6 },
    seats: { rows: 15, perSide: 8, middle: 16, pitch: 0.7, aisle: 1.4, first: 11, rowPitch: 1.34, rise: 0.62, curve: 0.01 },
    best: { row: 9, seat: 16 },
    price: 17,
    glow: 7.5,
  },
  {
    id: "noir",
    name: "Noir",
    line: "Recliners, ribbons of light",
    aspect: 2.39,
    screen: { width: 24.6, height: 10.3, bottom: 1.3 },
    room: { width: 27, height: 12.6, back: 3.2 },
    seats: { rows: 9, perSide: 4, middle: 10, pitch: 1.02, aisle: 1.4, first: 8.4, rowPitch: 2.05, rise: 0.5, curve: 0.012 },
    best: { row: 4, seat: 9 },
    price: 19,
    glow: 12,
  },
  {
    id: "palace",
    name: "Palace",
    line: "Red velvet, walnut and bronze",
    aspect: 1.85,
    screen: { width: 23.6, height: 12.76, bottom: 1.9 },
    room: { width: 29, height: 17.4, back: 3.6 },
    seats: { rows: 15, perSide: 7, middle: 18, pitch: 0.64, aisle: 1.35, first: 9.6, rowPitch: 1.16, rise: 0.36, curve: 0.012 },
    best: { row: 8, seat: 16 },
    price: 12,
    glow: 8,
  },
];

// How high the polished floor in front of the screen lies.
export const stageOf = (room) => (room.id === "palace" ? 0.85 : 0.02);

/*
  Where you can fly: inside the walls, in front of the screen and above the
  rows, which climb underneath you.
*/
export function keepInside(room, { x, y, z }) {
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
// "cut" is a shape picked by hand, which counts in every hall.
export function fitRoom(room, shape, cut = 0) {
  if (cut) return { ...room, aspect: cut };
  return room.own && shape ? { ...room, aspect: nearestFormat(shape), fitted: true } : room;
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
// The opening in the wall, the same for every shape.
export const wallOf = ({ screen: { width, height, bottom } }) => ({ width, height, bottom, middle: bottom + height / 2 });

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
export function seatView(room, choice, aspect, { base = 46, most = 96, wide = 98, margin = 1.08, lift = 0.05, standing = false } = {}) {
  const eye = eyeOf(room, choice, { standing });
  const { width, height, bottom, middle } = screenOf(room);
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
  const top = floorAt(room, rows);
  const back = hallDepth(room) - 0.9;
  const tall = aspect < 1;
  const eye = { x: 0, y: top + 3.4 - fly * (top - 1.6), z: back + (7 - back) * fly };
  // From the top of the screen down to a row a little ahead of you.
  const high = Math.atan2(bottom + height * (tall ? 1.12 : 1.16) - eye.y, eye.z);
  const low = -(tall ? 0.72 : 0.6) * (1 - fly) + Math.atan2(bottom - eye.y, eye.z) * fly;
  const across = Math.atan((width * (tall ? 0.53 : 0.62)) / eye.z / aspect);
  const half = Math.min(tall ? 0.86 : 0.74, Math.max((high - low) / 2, across));
  const pitch = (high + low) / 2 + fly * Math.atan2(middle - eye.y, eye.z) * 0.3;
  // How far the picture may slide up to leave room for the words below.
  const edge = Math.tan(Math.atan2(bottom + height - eye.y, eye.z) - pitch) / Math.tan(half);
  return { eye, yaw: 0, pitch, lens: (half * 360) / Math.PI, spare: Math.min(0.3, Math.max(0, 0.84 - edge)) };
}

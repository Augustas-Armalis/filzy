/*
  Puts a flat page element (the film's frame) on the screen inside the 3D room.
  The element's own pixels are mapped through the same camera that draws the
  room, and the result is one CSS matrix3d. The element never moves in the page,
  so the film in it never restarts.
*/

// Column-major 4x4 product, the order WebGL and three.js use.
export function multiply(a, b) {
  const out = new Array(16).fill(0);
  for (let column = 0; column < 4; column += 1) {
    for (let row = 0; row < 4; row += 1) {
      for (let k = 0; k < 4; k += 1) out[column * 4 + row] += a[k * 4 + row] * b[column * 4 + k];
    }
  }
  return out;
}

// "left, top, z" is the element's top left corner in the room, "scale" is metres
// per pixel. Needs transform-origin: 0 0 on an element at the stage's corner.
export function frameMatrix(viewProjection, { left, top, z = 0, scale }, { width, height }) {
  const m = viewProjection;
  const project = (x, y, depth, w) => {
    const cx = m[0] * x + m[4] * y + m[8] * depth + m[12] * w;
    const cy = m[1] * x + m[5] * y + m[9] * depth + m[13] * w;
    const cw = m[3] * x + m[7] * y + m[11] * depth + m[15] * w;
    return [(width / 2) * (cw + cx), (height / 2) * (cw - cy), cw];
  };
  const across = project(scale, 0, 0, 0);
  const down = project(0, -scale, 0, 0);
  const corner = project(left, top, z, 1);
  // Only the ratio matters. Dividing by a positive size keeps the numbers small
  // without flipping anything when the corner is behind the camera.
  const size = Math.max(Math.abs(corner[2]), Math.abs(across[2] * width), Math.abs(down[2] * height), 1e-6);
  const [ax, ay, aw, bx, by, bw, ox, oy, ow] = [...across, ...down, ...corner].map((value) => value / size);
  return [ax, ay, 0, aw, bx, by, 0, bw, 0, 0, 1, 0, ox, oy, 0, ow];
}

export function applyMatrix(m, x, y) {
  const w = m[3] * x + m[7] * y + m[15];
  return { x: (m[0] * x + m[4] * y + m[12]) / w, y: (m[1] * x + m[5] * y + m[13]) / w, w };
}

export const cssMatrix = (m) => `matrix3d(${m.map((value) => Number(value.toFixed(12))).join(",")})`;

// Keeps the part of a shape that lies on one side of a line.
const cutAway = (corners, inside) => corners.flatMap((from, index) => {
  const to = corners[(index + 1) % corners.length];
  const [a, b] = [inside(from), inside(to)];
  const kept = a >= 0 ? [from] : [];
  if (a >= 0 !== b >= 0) kept.push(from.map((value, axis) => value + (to[axis] - value) * (a / (a - b))));
  return kept;
});

// The outline of an upright rectangle at the front wall, as it lies in the window.
// It is cut to what is in front of you and not far outside the window: corners
// behind you would come out upside down, and huge numbers lose the shape.
export function outlineOf(matrix, { left, right, top, bottom }, { width, height }) {
  let corners = [[left, top], [right, top], [right, bottom], [left, bottom]].map(([x, y]) => [0, 1, 3].map((row) => matrix[row] * x + matrix[row + 4] * y + matrix[row + 12]));
  const sides = [([, , w]) => w - 0.05, ([x, , w]) => x + 1.5 * w, ([x, , w]) => 1.5 * w - x, ([, y, w]) => y + 1.5 * w, ([, y, w]) => 1.5 * w - y];
  for (const inside of sides) corners = cutAway(corners, inside);
  return corners.map(([x, y, w]) => [((x / w) * 0.5 + 0.5) * width, (0.5 - (y / w) * 0.5) * height]);
}

// Whether all of a box, in an element's own pixels, lies in the window. "spare" is how
// far it may stick out.
export function inSight(matrix, { left, top, right, bottom }, { width, height }, spare = 24) {
  return [[left, top], [right, top], [right, bottom], [left, bottom]].every(([px, py]) => {
    const { x, y, w } = applyMatrix(matrix, px, py);
    return w > 0.05 && x >= -spare && x <= width + spare && y >= -spare && y <= height + spare;
  });
}

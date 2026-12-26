import { BoxGeometry, BufferAttribute, BufferGeometry, InstancedMesh, Matrix4, Mesh, Points, Vector3 } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/* The small tools every hall is built with. */

// The same "random" numbers every time, so a hall always looks the same.
export function seeded(seed) {
  let state = seed;
  return () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
}

export const plain = (geometry) => { const flat = geometry.index ? geometry.toNonIndexed() : geometry; flat.deleteAttribute("uv"); return flat; };

// "shade" darkens a vertex: corners, undersides and places the light misses.
export function shaded(geometry, shade = 1) {
  const part = plain(geometry);
  const { count, array } = part.attributes.position;
  const values = new Float32Array(count);
  for (let i = 0; i < count; i += 1) values[i] = typeof shade === "function" ? shade(array[i * 3], array[i * 3 + 1], array[i * 3 + 2]) : shade;
  part.setAttribute("shade", new BufferAttribute(values, 1));
  return part;
}

/*
  A soft block: a box with real rounding, pushed into shape by "press", which gets
  a point (x, y, z from the middle) and moves it. Its normals follow the shape, so
  seams and pillows catch the light.
*/
export function cushion(width, height, depth, { cuts = [6, 6, 2], round = 0.05, press }) {
  let geometry = new BoxGeometry(width, height, depth, ...cuts);
  geometry.deleteAttribute("uv"); geometry.deleteAttribute("normal");
  geometry = mergeVertices(geometry, 1e-5);
  // Corners need the points more than flat middles do.
  const crowd = (value, size, count) => (count < 5 ? value : Math.sign(value) * (size / 2) * (1 - (1 - Math.min(1, Math.abs(value) / (size / 2))) ** 1.7));
  const at = geometry.attributes.position;
  const half = [width / 2, height / 2, depth / 2];
  const point = new Vector3();
  const core = new Vector3();
  for (let i = 0; i < at.count; i += 1) {
    point.set(crowd(at.getX(i), width, cuts[0]), crowd(at.getY(i), height, cuts[1]), crowd(at.getZ(i), depth, cuts[2]));
    core.set(...point.toArray().map((value, axis) => Math.max(-(half[axis] - round), Math.min(half[axis] - round, value))));
    point.sub(core);
    if (point.lengthSq() > 1e-9) point.setLength(round);
    point.add(core);
    press?.(point);
    at.setXYZ(i, point.x, point.y, point.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

export class Parts {
  constructor() { this.list = []; }
  add(geometry, shade = 1) { this.list.push(shaded(geometry, shade)); return this; }
  box(width, height, depth, x, y, z, { shade = 1, round = 0, segments = 1, tilt = 0, turn = 0 } = {}) {
    const geometry = round ? new RoundedBoxGeometry(width, height, depth, segments, round) : new BoxGeometry(width, height, depth);
    if (tilt) geometry.rotateX(tilt);
    if (turn) geometry.rotateY(turn);
    geometry.translate(x, y, z);
    return this.add(geometry, shade);
  }
  // A flat panel between four corners, listed anticlockwise as you look at it.
  quad(a, b, c, d, shades = 1) {
    const geometry = new BufferGeometry();
    const face = new Vector3().subVectors(new Vector3(...b), new Vector3(...a)).cross(new Vector3().subVectors(new Vector3(...d), new Vector3(...a))).normalize();
    const order = [a, b, c, a, c, d];
    const tone = Array.isArray(shades) ? shades : [shades, shades, shades, shades];
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(order.flat()), 3));
    geometry.setAttribute("normal", new BufferAttribute(new Float32Array(order.flatMap(() => face.toArray())), 3));
    geometry.setAttribute("shade", new BufferAttribute(new Float32Array([tone[0], tone[1], tone[2], tone[0], tone[2], tone[3]]), 1));
    this.list.push(geometry);
    return this;
  }
  geometry() { return mergeGeometries(this.list); }
  mesh(material, order = 0) { const mesh = new Mesh(this.geometry(), material); mesh.renderOrder = order; this.list.forEach((part) => part.dispose()); return mesh; }
}

// Panels that carry a picture. "cell" is the part of it to show: from, to (0 to 1).
export class Prints {
  constructor() { this.at = []; this.uv = []; }
  quad(a, b, c, d, [from, to] = [0, 1]) {
    this.at.push(...a, ...b, ...c, ...a, ...c, ...d);
    this.uv.push(from, 0, to, 0, to, 1, from, 0, to, 1, from, 1);
    return this;
  }
  mesh(material, order = 0) {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(this.at), 3));
    geometry.setAttribute("uv", new BufferAttribute(new Float32Array(this.uv), 2));
    const mesh = new Mesh(geometry, material);
    mesh.renderOrder = order;
    return mesh;
  }
}

export function instances(geometry, material, matrices) {
  const mesh = new InstancedMesh(geometry, material, matrices.length);
  matrices.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
  mesh.frustumCulled = false;
  return mesh;
}
export const place = (x, y, z, turn = 0, scale = [1, 1, 1]) => new Matrix4().makeRotationY(turn).scale(new Vector3(...scale)).setPosition(x, y, z);

export function glowPoints(material, spots) {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(spots.flat()), 3));
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 5;
  return points;
}

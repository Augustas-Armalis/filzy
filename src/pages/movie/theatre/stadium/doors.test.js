import { describe, expect, it } from "vitest";
import { hallDepth, ROOMS, seatPosition, seatsPerRow } from "@/pages/movie/theatre/rooms";
import { BOWL, DANCER, doorAt, doorsOf, heard, isBehind, keepOutside, nearest, PASSAGE, passDoor, SCREEN, tell, toDoor, toHall } from "@/pages/movie/theatre/stadium/doors";

const halls = ROOMS.map((room) => [room.name, room]);

describe("the exit doors", () => {
  it.each(halls)("%s has four of them, in its walls and clear of the seats", (_, room) => {
    const doors = doorsOf(room);
    expect(doors.map((door) => door.id)).toEqual([0, 1, 2, 3]);
    for (const door of doors) {
      expect(Math.abs(door.x)).toBeLessThan(room.room.width / 2);
      expect(door.z).toBeGreaterThan(0);
      expect(door.z).toBeLessThan(hallDepth(room));
      expect(door.y + door.height).toBeLessThan(room.room.height);
      // One step in front of it you stand in the hall, one step behind it you do not.
      const front = toHall(door, { x: 0, y: 1, z: 1 });
      expect(Math.abs(front.x)).toBeLessThan(room.room.width / 2);
      expect(front.z > 0 && front.z < hallDepth(room)).toBe(true);
      const behind = toHall(door, { x: 0, y: 1, z: -1 });
      expect(Math.abs(behind.x) > room.room.width / 2 || behind.z > hallDepth(room)).toBe(true);
      for (let row = 0; row < room.seats.rows; row += 1) for (const seat of [1, seatsPerRow(room)]) {
        const at = seatPosition(room, { row, seat });
        expect(Math.hypot(at.x - front.x, at.z - front.z)).toBeGreaterThan(0.5);
      }
    }
  });

  it.each(halls)("%s: a look at a door finds that door, a look past it finds none", (_, room) => {
    const doors = doorsOf(room);
    for (const door of doors) {
      const origin = toHall(door, { x: 0.8, y: 2, z: 4 });
      const middle = toHall(door, { x: 0, y: 1.1, z: 0 });
      const way = { x: middle.x - origin.x, y: middle.y - origin.y, z: middle.z - origin.z };
      const long = Math.hypot(way.x, way.y, way.z);
      const direction = { x: way.x / long, y: way.y / long, z: way.z / long };
      const hit = doorAt(doors, origin, direction);
      expect(hit.door.id).toBe(door.id);
      expect(hit.far).toBeCloseTo(long, 5);
      expect(doorAt(doors, origin, { x: -direction.x, y: -direction.y, z: -direction.z })?.door.id).not.toBe(door.id);
      expect(doorAt([door], origin, { x: 0, y: 1, z: 0 })).toBeNull();
      expect(doorAt([door], toHall(door, { x: 0, y: 1, z: -3 }), direction)).toBeNull();
      expect(nearest(doors, origin).door.id).toBe(door.id);
    }
  });

  it("turns a place into the door's directions and back", () => {
    for (const door of doorsOf(ROOMS[0])) {
      const at = { x: 3.2, y: 1.4, z: -7.7 };
      const back = toDoor(door, toHall(door, at));
      for (const axis of ["x", "y", "z"]) expect(back[axis]).toBeCloseTo(at[axis], 9);
    }
  });
});

describe("flying through", () => {
  const [, , door] = doorsOf(ROOMS[0]);
  // Flies one way for a while, the hall stops you at its wall.
  const fly = (from, way, open, seconds = 4) => {
    let at = toHall(door, from);
    for (let i = 0; i < seconds * 60; i += 1) {
      const here = toDoor(door, at);
      const to = toHall(door, { x: here.x + way.x / 60, y: here.y + (way.y || 0) / 60, z: here.z + way.z / 60 });
      const local = toDoor(door, to);
      const keep = toHall(door, { ...local, z: Math.max(0.5, local.z) });
      at = passDoor(door, at, to, keep, open, 1 / 60);
    }
    return toDoor(door, at);
  };

  it("needs an open door", () => {
    expect(fly({ x: 0, y: 1.5, z: 3 }, { x: 0, z: -5 }, false).z).toBeGreaterThan(0);
    expect(fly({ x: 0, y: 1.5, z: 3 }, { x: 0, z: -5 }, true).z).toBeLessThan(-5);
  });
  it("forgives a crooked approach, but not a wall", () => {
    expect(fly({ x: 1.2, y: 2.3, z: 3 }, { x: 0, z: -4 }, true).z).toBeLessThan(-4);
    expect(fly({ x: 4, y: 1.5, z: 3 }, { x: 0, z: -4 }, true).z).toBeGreaterThan(0);
  });
  it("leads back the same way", () => {
    expect(fly({ x: 0.3, y: 1.5, z: -PASSAGE - 6 }, { x: 0, z: 7 }, true).z).toBeGreaterThan(0.5);
    expect(fly({ x: 0, y: 1.5, z: -3 }, { x: 0, z: 7 }, false).z).toBeLessThan(0);
  });
  it("keeps you inside the stadium", () => {
    for (let i = 0; i < 400; i += 1) {
      const at = keepOutside({ x: Math.sin(i) * 300, y: Math.cos(i * 1.7) * 90, z: -PASSAGE - 1 - (i % 40) * 8 });
      expect(Math.hypot(at.x, at.z - BOWL.z)).toBeLessThan(106);
      expect(at.y).toBeLessThanOrEqual(42);
      expect(at.y).toBeGreaterThan(-8);
      expect(at.z).toBeGreaterThan(SCREEN.z);
      if (at.y < 9) expect(Math.hypot(at.x - DANCER.x, at.z - DANCER.z)).toBeGreaterThan(5.9);
    }
    expect(Math.abs(keepOutside({ x: 9, y: 9, z: -4 }).x)).toBeLessThan(1);
  });
});

describe("what friends hear of it", () => {
  it("fits through the server and comes out the same", () => {
    for (const at of [{ x: 0, y: 1.5, z: -1 }, { x: 90, y: 42, z: -150 }, { x: -100, y: -6, z: -86 }]) {
      const said = tell(at);
      expect(Math.abs(said[0])).toBeLessThanOrEqual(60);
      expect(said[1] >= 0 && said[1] <= 60).toBe(true);
      expect(said[2] >= 0 && said[2] <= 120).toBe(true);
      expect(isBehind(said)).toBe(true);
      const back = heard(said);
      for (const axis of ["x", "y", "z"]) expect(Math.abs(back[axis] - at[axis])).toBeLessThan(0.05);
    }
  });
  it("never takes somebody in the hall for somebody outside", () => {
    for (const { room } of ROOMS) expect(isBehind([0, room.height, 3])).toBe(false);
    expect(isBehind(null)).toBe(false);
  });
});

// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Object3D, PerspectiveCamera, Scene } from "three";
import { RoomEngine } from "@/pages/movie/theatre/engine";
import { roomById, ROOMS } from "@/pages/movie/theatre/rooms";
import { CURTAIN, PASSAGE, toDoor, toHall } from "@/pages/movie/theatre/stadium/doors";
import { Doorway } from "@/pages/movie/theatre/stadium/doorway";

const spring = (value) => ({ value, goal: value, speed: 0, time: 1, land() { this.value = this.goal; } });
function fakeRun() {
  return {
    springs: { x: spring(0), y: spring(4), z: spring(14), yaw: spring(0), pitch: spring(0), lens: spring(50), lookYaw: spring(0), lookPitch: spring(0) },
    scene: new Scene(), camera: new PerspectiveCamera(), size: { width: 1440, height: 900 }, shared: { uTime: { value: 0 } }, ratio: 1,
    flight: { side: 0, up: 0, ahead: 0, speed: [0, 0, 0] },
    wake: vi.fn(), scale: vi.fn(),
  };
}
const shows = [];
class Show {
  constructor() { this.spill = new Object3D(); this.video = { toggle: vi.fn() }; for (const name of ["fit", "start", "stop", "dispose", "skip", "mute"]) this[name] = vi.fn(); this.opened = 0; this.built = true; this.bang = -1; this.knock = vi.fn(() => { this.asked = true; }); this.step = vi.fn((delta) => { if (!this.asked) return; this.opened = Math.min(1, this.opened + delta / 2); if (this.opened === 1) this.bang += delta; }); shows.push(this); }
  async prepare() { if (Show.broken) throw new Error("no"); }
}
const settle = async () => { for (let i = 0; i < 12; i += 1) await Promise.resolve(); };

describe("a door and what is behind it", () => {
  let run; let door; let load; let onAway; let onHush;
  const make = (options = {}) => { run = fakeRun(); load = vi.fn(async () => ({ Show })); onHush = vi.fn(); onAway = vi.fn(); door = new Doorway(run, { load, onHush, onAway, rest: 5000, ...options }); door.enter(ROOMS[0], [0, 1, 2, 3].map(() => new Object3D())); };
  const play = (seconds) => { for (let i = 0; i < seconds * 60; i += 1) door.step(1 / 60); };
  const local = () => toDoor(door.door, door.spot());
  // Straight ahead with the keys held, in the door's own direction.
  const fly = (seconds, way = -1) => { for (let i = 0; i < seconds * 60; i += 1) { const from = door.spot(); const at = toDoor(door.door, from); const to = toHall(door.door, { ...at, z: at.z + (way * door.pace) / 60 }); door.put(door.inside(from, to, at.z >= 0 && toDoor(door.door, to).z < 0.2 ? from : to, 1 / 60)); door.step(1 / 60); } };
  const enterBy = async (id) => { stand(id, 3); play(0.1); await settle(); play(1.2); fly(1); };
  const stand = (id, z) => door.put(toHall(door.doors[id], { x: 0, y: 1.5, z }));
  beforeEach(() => { vi.useFakeTimers(); shows.length = 0; Show.broken = false; make(); });
  afterEach(() => { door.dispose(); vi.useRealTimers(); });

  it("asks a phone for nothing until you come close", async () => {
    make({ light: true });
    play(5);
    expect(load).not.toHaveBeenCalled();
    stand(2, 17); play(2);
    expect(load).not.toHaveBeenCalled();
    stand(2, 5); play(0.1);
    expect(load).toHaveBeenCalledTimes(1);
    await settle(); play(1);
    expect(load).toHaveBeenCalledTimes(1);
    expect(door.show).toBe(shows[0]);
  });

  it("has everything ready on a computer long before you reach a door", async () => {
    stand(2, 17); play(0.1);
    expect(load).toHaveBeenCalledTimes(1);
    await settle(); stand(2, 8);
    // Straight at it from eight metres, without ever slowing down.
    const from = local().z; fly(1.2);
    expect(from - local().z).toBeGreaterThan(8.8);
    expect(door.away).toBe(true);
  });

  it("asks for nothing while you sit beside a door", () => {
    run.flight = null;
    stand(2, 2); play(3);
    expect(load).not.toHaveBeenCalled();
  });

  it("stays shut until everything is ready, and never moves you by itself", async () => {
    let ready;
    make({ load: () => new Promise((resolve) => { ready = () => resolve({ Show }); }) });
    stand(3, 3); const before = door.spot(); play(4);
    expect(door.swing).toBe(0);
    ready(); await settle(); play(3);
    expect(door.swing).toBe(1);
    expect(door.away).toBe(false);
    expect(door.spot()).toEqual(before);
  });

  it("is a place you fly in and out of", async () => {
    await enterBy(3);
    expect(door.away).toBe(true);
    expect(onAway).toHaveBeenLastCalledWith(true);
    fly(2); play(1);
    expect(door.swing).toBe(0);
    expect(door.isAlone).toBe(true);
    expect(onHush).toHaveBeenLastCalledWith(true);
    fly(8);
    // The curtain opens for you, and behind it you go on.
    expect(shows[0].knock).toHaveBeenCalled();
    expect(local().z).toBeLessThan(-PASSAGE);
    const there = door.spot(); play(5);
    expect(door.spot()).toEqual(there);
    stand(3, -5); play(1.5); fly(1.2, 1);
    expect(door.away).toBe(false);
    expect(onHush).toHaveBeenLastCalledWith(false);
    expect(local().z).toBeGreaterThan(0);
  });

  it.each(ROOMS.flatMap((room) => [0, 1, 2, 3].map((id) => [room.id, id])))("%s: door %i lets you fly in and out with the keys", async (name, id) => {
    door.enter(roomById(name), [0, 1, 2, 3].map(() => new Object3D()));
    Object.assign(run, { room: roomById(name), beyond: door });
    const press = (seconds, turn) => { run.springs.yaw.value = door.doors[id].yaw + turn; run.flight.ahead = 1; for (let i = 0; i < seconds * 60; i += 1) { RoomEngine.prototype.fly.call(run, 1 / 60); door.step(1 / 60); } };
    stand(id, 3); play(0.1); await settle(); play(1.2);
    press(1.6, 0);
    expect(door.away).toBe(true);
    press(2.4, Math.PI);
    expect(door.away).toBe(false);
    expect(local().z).toBeGreaterThan(1);
  });

  it("only holds you at the curtain while there is no arena behind it yet", async () => {
    await enterBy(2);
    shows[0].built = false;
    fly(12);
    expect(local().z).toBeCloseTo(-CURTAIN + 2.2, 1);
  });

  it("brings you back in front of the door on Esc, stops at once and lets go after a while", async () => {
    const fade = vi.fn(async () => {});
    make({ fade, light: true });
    await enterBy(1); fly(3);
    expect(door.turnBack()).toBe(true);
    expect(door.turnBack()).toBe(true);
    await settle();
    expect(door.away).toBe(false);
    expect(fade).toHaveBeenCalledTimes(2);
    expect(local().z).toBeGreaterThan(3);
    play(3);
    const [show] = shows;
    expect(door.swing).toBe(0);
    expect(show.stop).toHaveBeenCalled();
    // Sat down again.
    run.flight = null; play(0.1);
    vi.advanceTimersByTime(5100);
    expect(show.dispose).toHaveBeenCalledTimes(1);
    expect(door.show).toBeNull();
    expect(run.scene.children).toHaveLength(0);
    expect(door.turnBack()).toBe(false);
    // And it all works a second time.
    run.flight = { speed: [0, 0, 0] };
    await enterBy(1);
    expect(load).toHaveBeenCalledTimes(2);
    expect(door.away).toBe(true);
  });

  it("does not unload while you are away", async () => {
    await enterBy(2); fly(2);
    vi.advanceTimersByTime(60_000); play(1);
    expect(shows[0].dispose).not.toHaveBeenCalled();
    expect(door.away).toBe(true);
  });

  it("is only a door when its show cannot be had", async () => {
    make({ load: async () => { throw new Error("offline"); } });
    stand(2, 3); play(0.1); await settle(); play(1);
    expect(door.swing).toBe(0);
    Show.broken = true;
    make();
    stand(2, 3); play(0.1); await settle();
    expect(shows.at(-1).dispose).toHaveBeenCalled();
    expect(door.swing).toBe(0);
  });

  it("lets go when the hall changes or closes, also halfway through loading", async () => {
    stand(2, 5); play(0.1); await settle();
    door.enter(roomById("palace"), []);
    expect(shows[0].dispose).toHaveBeenCalledTimes(1);
    expect(door.door).toBeNull();
    stand(2, 5); play(0.1);
    door.dispose();
    await settle();
    expect(door.show).toBeNull();
    expect(shows.slice(1).every((show) => show.dispose.mock.calls.length === 1)).toBe(true);
  });

  it("begins without its bang with reduced motion", async () => {
    make({ calm: true });
    await enterBy(2);
    expect(door.away).toBe(true);
    expect(shows[0].skip).toHaveBeenCalled();
  });

  it("puts friends behind your door, whichever one they took", async () => {
    await enterBy(2); fly(8);
    const { x, y, z } = door.spot();
    const said = door.said([x, y, z], run.springs.yaw.value);
    const other = new Doorway(fakeRun(), { load });
    other.enter(ROOMS[0], []);
    other.choose(other.doors[1]);
    const seen = other.friend(said.at, said.yaw);
    const [mine, theirs] = [local(), toDoor(other.door, seen.at)];
    for (const axis of ["x", "y", "z"]) expect(theirs[axis]).toBeCloseTo(mine[axis], 0);
    expect(other.friend([1, 2, 3], 0.4)).toEqual({ at: { x: 1, y: 2, z: 3 }, yaw: 0.4 });
    expect(other.friend(null, 0.4)).toEqual({ at: null, yaw: 0.4 });
  });
});

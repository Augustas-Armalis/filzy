// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Object3D, PerspectiveCamera, Scene } from "three";
import { roomById, ROOMS } from "@/pages/movie/theatre/rooms";
import { PASSAGE, toDoor, toHall } from "@/pages/movie/theatre/stadium/doors";
import { Doorway, Glide, restingSpot } from "@/pages/movie/theatre/stadium/doorway";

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
  constructor() { this.spill = new Object3D(); this.video = { toggle: vi.fn() }; for (const name of ["fit", "start", "stop", "dispose", "skip", "mute"]) this[name] = vi.fn(); this.opened = 0; this.bang = -1; this.knock = vi.fn(() => { this.asked = true; }); this.step = vi.fn((delta) => { if (!this.asked) return; this.opened = Math.min(1, this.opened + delta / 2); if (this.opened === 1) this.bang += delta; }); shows.push(this); }
  async prepare() { if (Show.broken) throw new Error("no"); }
}
const settle = async () => { for (let i = 0; i < 12; i += 1) await Promise.resolve(); };

describe("a door and what is behind it", () => {
  let run; let door; let load; let onHome; let onAway;
  const make = (options = {}) => { run = fakeRun(); load = vi.fn(async () => ({ Show })); onHome = vi.fn(); onAway = vi.fn(); door = new Doorway(run, { load, onHome, onAway, rest: 5000, ...options }); door.enter(ROOMS[0], [0, 1, 2, 3].map(() => new Object3D())); };
  const play = (seconds) => { for (let i = 0; i < seconds * 60; i += 1) { if (run.flight) door.carry(1 / 60); door.step(1 / 60); } };
  const local = () => toDoor(door.door, door.spot());
  const stand = (id, z) => door.put(toHall(door.doors[id], { x: 0, y: 1.5, z }));
  beforeEach(() => { vi.useFakeTimers(); shows.length = 0; Show.broken = false; make(); });
  afterEach(() => { door.dispose(); vi.useRealTimers(); });

  it("asks for nothing until you come close", async () => {
    play(5);
    expect(load).not.toHaveBeenCalled();
    stand(2, 12); play(2);
    expect(load).not.toHaveBeenCalled();
    stand(2, 5); play(0.1);
    expect(load).toHaveBeenCalledTimes(1);
    await settle(); play(1);
    expect(load).toHaveBeenCalledTimes(1);
    expect(door.show).toBe(shows[0]);
  });

  it("asks for nothing while you sit beside a door", () => {
    run.flight = null;
    stand(2, 2); play(3);
    expect(load).not.toHaveBeenCalled();
  });

  it("stays shut until everything is ready, then carries you through", async () => {
    let ready;
    make({ load: () => new Promise((resolve) => { ready = () => resolve({ Show }); }) });
    door.go(door.doors[3], "seat");
    play(8);
    expect(door.swing).toBe(0);
    expect(door.away).toBe(false);
    expect(local().z).toBeGreaterThan(1);
    ready(); await settle(); play(34);
    expect(door.away).toBe(true);
    expect(onAway).toHaveBeenLastCalledWith(true);
    expect(door.glide).toBeNull();
    expect(door.swing).toBe(0);
    expect(door.isAlone).toBe(true);
    expect(local().z).toBeLessThan(-40);
    expect(shows[0].start).toHaveBeenCalled();
  });

  it("brings you back to your seat, stops at once and lets go after a while", async () => {
    door.go(door.doors[1], "seat");
    await settle(); play(36);
    expect(door.turnBack()).toBe(true);
    expect(door.turnBack()).toBe(true);
    play(24);
    expect(door.away).toBe(false);
    expect(onHome).toHaveBeenCalledWith("seat");
    run.flight = null;
    play(3);
    const [show] = shows;
    expect(door.swing).toBe(0);
    expect(show.stop).toHaveBeenCalled();
    const steps = show.step.mock.calls.length;
    play(1);
    expect(show.step.mock.calls.length).toBe(steps);
    expect(door.step(1 / 60)).toBe(false);
    expect(show.dispose).not.toHaveBeenCalled();
    vi.advanceTimersByTime(5100);
    expect(show.dispose).toHaveBeenCalledTimes(1);
    expect(door.show).toBeNull();
    expect(run.scene.children).toHaveLength(0);
    // And it all works a second time.
    run.flight = { side: 0, up: 0, ahead: 0, speed: [0, 0, 0] };
    door.go(door.doors[1], "seat");
    await settle(); play(36);
    expect(load).toHaveBeenCalledTimes(2);
    expect(door.away).toBe(true);
  });

  it("puts a flyer back where they pressed the door", async () => {
    const before = door.spot();
    door.go(door.doors[0], "air");
    await settle(); play(36);
    door.turnBack(); play(26);
    const after = door.spot();
    for (const axis of ["x", "y", "z"]) expect(after[axis]).toBeCloseTo(before[axis], 0);
    expect(onAway).toHaveBeenLastCalledWith(false);
    expect(run.flight).toBeTruthy();
  });

  it("does not unload while you are away", async () => {
    door.go(door.doors[2], "seat");
    await settle(); play(36);
    vi.advanceTimersByTime(60_000); play(1);
    expect(shows[0].dispose).not.toHaveBeenCalled();
    expect(door.away).toBe(true);
  });

  it("gives the controls to whoever takes them", async () => {
    door.go(door.doors[2], "seat");
    await settle();
    for (let i = 0; i < 60 * 30 && !(door.away && local().z < -PASSAGE - 3); i += 1) play(1 / 60);
    run.flight.ahead = 1;
    expect(door.carry(1 / 60)).toBe(false);
  });

  it("is only a door when its show cannot be had", async () => {
    make({ load: async () => { throw new Error("offline"); } });
    door.go(door.doors[2], "seat");
    await settle();
    expect(onHome).toHaveBeenCalledWith("seat");
    expect(door.glide).toBeNull();
    Show.broken = true;
    make();
    door.go(door.doors[2], "seat");
    await settle();
    expect(shows.at(-1).dispose).toHaveBeenCalled();
    expect(onHome).toHaveBeenCalledWith("seat");
  });

  it("does not wait for ever", () => {
    make({ load: () => new Promise(() => {}) });
    door.go(door.doors[2], "seat");
    play(2);
    vi.advanceTimersByTime(13_000);
    expect(onHome).toHaveBeenCalledWith("seat");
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

  it("turns nobody through the air with reduced motion", async () => {
    const fade = vi.fn(async () => {});
    make({ calm: true, fade });
    const before = door.spot();
    door.go(door.doors[2], "seat");
    await settle();
    expect(door.away).toBe(true);
    expect(door.glide).toBeNull();
    expect(fade).toHaveBeenCalledTimes(2);
    expect(door.turnBack()).toBe(true);
    await settle();
    expect(door.away).toBe(false);
    expect(door.spot()).toEqual(before);
    expect(shows[0].stop).toHaveBeenCalled();
    vi.advanceTimersByTime(5100);
    expect(shows[0].dispose).toHaveBeenCalled();
  });

  it("puts friends behind your door, whichever one they took", async () => {
    door.go(door.doors[2], "seat");
    await settle(); play(36);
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

describe("the way there", () => {
  it("waits at the gate and ends softly", () => {
    const glide = new Glide([{ x: 0, y: 0, z: 10 }, { x: 0, y: 0, z: 4 }, { x: 0, y: 0, z: -10 }], { gate: 1 });
    let at;
    for (let i = 0; i < 600; i += 1) at = glide.step(1 / 60, { fast: 6, push: 6, open: false });
    expect(at.z).toBeCloseTo(4, 1);
    let last = at.z;
    for (let i = 0; i < 600 && !glide.done; i += 1) { at = glide.step(1 / 60, { fast: 6, push: 6, open: true }); expect(last - at.z).toBeLessThan(0.2); last = at.z; }
    expect(glide.done).toBe(true);
    expect(at.z).toBeCloseTo(-10, 0);
  });
  it("stops further away on a narrow screen", () => {
    expect(restingSpot(0.5, 82).z).toBeGreaterThan(restingSpot(1.8, 62).z);
  });
});

import { CatmullRomCurve3, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Vector3, Vector4 } from "three";
import { doorAt, doorsOf, heard, isBehind, nearest, passDoor, PASSAGE, SCREEN, tell, toDoor, toHall } from "@/pages/movie/theatre/stadium/doors";

/*
  What an exit door does. Until somebody comes close to one or presses it, a door
  is only a door: nothing is fetched, built or drawn for it. Then show.js is
  loaded, and the door stays shut until everything behind it is ready, so there is
  never a loading picture.

  Both sides are separate scenes in one canvas. While the door is open the far
  side is drawn first and the near side over it, with the doorway left free. With
  the door shut behind you only the far side is drawn and the hall rests. The film
  is never touched, it plays on in its own frame.
*/
const FETCH = 7;
const OPEN = 3.7;
const LEAVE = 5.6;
// The door swings into the hall, a little further than square.
const WIDE = 1.8;
// This close to the door you are drawn on the side you look at, so its frame never cuts the view.
const SILL = 0.35;
const REST = 20_000;
const PATIENCE = 12_000;
const between = (low, high, value) => Math.max(low, Math.min(high, value));
const vector = ({ x, y, z }) => new Vector3(x, y, z);
const turned = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/*
  A way through the air. It speeds up and slows down by itself, and waits at a
  gate for as long as that is closed.
*/
export class Glide {
  constructor(points, { gate = -1 } = {}) {
    const clean = points.filter((point, index) => !index || vector(point).distanceTo(vector(points[index - 1])) > 0.05);
    if (gate >= 0) gate -= points.length - clean.length;
    this.curve = new CatmullRomCurve3(clean.map(vector), false, "centripetal");
    this.curve.arcLengthDivisions = 60 * clean.length;
    const lengths = this.curve.getLengths();
    this.length = lengths[lengths.length - 1];
    this.gate = gate < 0 ? -1 : lengths[Math.round((gate / (clean.length - 1)) * (lengths.length - 1))];
    this.along = 0;
    this.speed = 0;
  }
  at(along) { return this.curve.getPointAt(between(0, 1, along / this.length)); }
  step(delta, { fast, push, open }) {
    const end = this.gate >= 0 && !open && this.along <= this.gate ? this.gate : this.length;
    const left = Math.max(0, end - this.along);
    const wanted = Math.min(fast, Math.sqrt(2 * push * left));
    this.speed = wanted < this.speed ? Math.max(wanted, this.speed - push * 2.4 * delta) : Math.min(wanted, this.speed + push * delta);
    this.along = Math.min(end, this.along + this.speed * delta);
    if (left < 0.02) this.speed = 0;
    this.done = this.length - this.along < 0.05;
    return this.at(this.along);
  }
}

// How far from the big screen you stop, so that all of it is in view.
export function restingSpot(aspect, lens) {
  const across = Math.tan((lens * Math.PI) / 360) * aspect;
  const far = between(74, 122, (SCREEN.width * 0.6) / across);
  return { x: 0, y: 6 + (far - 74) * 0.05, z: SCREEN.z + far };
}

export class Doorway {
  constructor(run, { calm = false, light = false, host, cover, load = () => import("@/pages/movie/theatre/stadium/show"), fade, onAway, onAlone, onHome, onSound, rest = REST } = {}) {
    Object.assign(this, { run, calm, light, host, cover, load, fade, onAway, onAlone, onHome, onSound, rest });
    this.doors = [];
    this.door = null;
    this.show = null;
    this.swing = 0;
    this.speed = 0;
    this.away = false;
    this.resting = 0;
    this.glide = null;
    this.view = new PerspectiveCamera(50, 1, 0.06, 420);
    this.view.rotation.order = "YXZ";
    this.box = new Vector4();
  }

  /* The hall this door belongs to. */

  enter(room, leaves = []) {
    if (this.room?.key === room.key) return;
    if (this.room?.id === room.id) {
      // The same hall with its screen in another shape: other leaves, the same doors.
      const open = this.leaves.map((leaf) => leaf.rotation.y);
      const index = this.doors.indexOf(this.door);
      this.room = room; this.doors = doorsOf(room); this.leaves = leaves;
      this.door = this.doors[index] || null;
      leaves.forEach((leaf, at) => { if (open[at] != null) leaf.rotation.y = open[at]; });
      return;
    }
    this.unload();
    this.room = room;
    this.doors = doorsOf(room);
    this.leaves = leaves;
    this.door = null;
  }
  spot() { const { x, y, z } = this.run.springs; return { x: x.value, y: y.value, z: z.value }; }
  put({ x, y, z }) {
    const { springs } = this.run;
    for (const [name, value] of [["x", x], ["y", y], ["z", z]]) { springs[name].value = value; springs[name].goal = value; springs[name].speed = 0; }
  }
  get inPassage() { return this.away && toDoor(this.door, this.spot()).z > -PASSAGE; }
  get pace() { return this.away && !this.inPassage ? 21 : 7.5; }

  /* Fetching what is behind it, and letting go of it again. */

  fetch() {
    this.stay();
    if (this.show || this.coming || this.gone) return this.coming;
    const turn = {};
    this.turn = turn;
    this.coming = (async () => {
      let made = null;
      try {
        const { Show } = await this.load();
        if (this.turn !== turn) return;
        made = new Show({ shared: this.run.shared, light: this.light, calm: this.calm, host: this.host, cover: this.cover, onSound: this.onSound });
        await made.prepare(this.run, this.view);
        if (this.turn !== turn) { made.dispose(); return; }
        this.show = made;
        this.run.scene.add(made.spill, this.gap());
        this.dress();
      } catch {
        // Then it is only a door after all.
        made?.dispose();
        if (this.turn === turn) this.stuck();
      } finally {
        if (this.turn === turn) { this.coming = null; if (this.show && !this.wanted) this.later(); }
        this.run.wake();
      }
    })();
    return this.coming;
  }
  stuck() { if (this.glide && !this.away) { this.glide = null; this.onHome?.(this.came); } }
  // Shut and left alone for a while: everything behind the door goes.
  later() {
    this.stay();
    this.resting = window.setTimeout(() => { this.resting = 0; if (this.away || this.wanted || this.glide) this.later(); else this.unload(); }, this.rest);
  }
  stay() { window.clearTimeout(this.resting); this.resting = 0; }
  unload() {
    this.stay();
    window.clearTimeout(this.patience);
    this.turn = null;
    this.coming = null;
    const { show, run: { scene } } = this;
    this.leaf(0);
    if (show) { scene.remove(show.spill); show.dispose(); }
    if (this.mask) { scene.remove(this.mask); this.mask.geometry.dispose(); this.mask.material.dispose(); this.mask = null; }
    this.show = null;
    this.swing = 0; this.speed = 0;
    this.wanted = false;
    this.returning = false;
    this.home = false;
    this.glide = null;
    this.alone(false);
    this.leave(false);
  }
  dispose() { this.gone = true; this.unload(); }

  // The doorway itself: it hides the wall behind it without covering what is already drawn there.
  gap() {
    this.mask = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ colorWrite: false }));
    this.mask.renderOrder = -10;
    this.mask.visible = false;
    return this.mask;
  }
  dress() {
    const { show, door, mask } = this;
    if (!show || !door) return;
    show.fit(door);
    const middle = toHall(door, { x: 0, y: door.height / 2, z: -0.046 });
    mask.position.set(middle.x, middle.y, middle.z);
    mask.rotation.y = door.yaw;
    mask.scale.set(door.width, door.height, 1);
    show.spill.position.set(door.x, door.y, door.z);
    show.spill.rotation.y = door.yaw;
  }
  choose(door) {
    if (this.door === door) return;
    this.leaf(0);
    this.door = door;
    this.swing = 0; this.speed = 0;
    this.dress();
  }
  leaf(swing) { const leaf = this.door && this.leaves?.[this.door.id]; if (leaf) leaf.rotation.y = this.door.yaw - WIDE * swing; }

  /* Pressing a door, and coming back. */

  at(ray, blocked = Infinity) {
    if (this.away || this.glide) return null;
    const hit = doorAt(this.doors, ray.origin, ray.direction);
    return hit && hit.far < blocked ? hit.door : null;
  }

  go(door, came) {
    if (this.away || this.gone) return;
    this.choose(door);
    this.came = came;
    this.from = this.spot();
    this.free = false;
    this.looked = 0;
    this.fetch();
    if (this.calm) { this.jump(true); return; }
    const start = this.spot();
    const lane = [{ x: 0, y: 1.55, z: 2.7 }, { x: 0, y: 1.5, z: 0 }, { x: 0, y: 1.5, z: -7 }, { x: 0, y: 1.6, z: -PASSAGE + 0.4 }, { x: 0, y: 3.4, z: -PASSAGE - 9 }];
    const { size, springs } = this.run;
    const end = restingSpot(size.width / size.height, this.lens());
    const points = [...lane, end].map((point) => toHall(door, point));
    const far = Math.hypot(points[0].x - start.x, points[0].z - start.z);
    // Over the heads, not through them.
    const over = far > 5 ? [{ x: (start.x + points[0].x) / 2, y: Math.max((start.y + points[0].y) / 2 + 0.5, start.y * 0.7 + 0.6), z: (start.z + points[0].z) / 2 }] : [];
    this.glide = new Glide([start, ...over, ...points], { gate: over.length + 1 });
    this.home = false;
    springs.lookYaw.goal = 0; springs.lookPitch.goal = 0;
    this.patience = window.setTimeout(() => { if (this.glide && !this.show) this.stuck(); }, PATIENCE);
    this.run.wake();
  }
  lens() { const { size } = this.run; return size && size.width < size.height ? 82 : 62; }

  // True if you were behind the door, and are now on the way back.
  turnBack() {
    if (!this.away) { if (this.glide) { this.glide = null; window.clearTimeout(this.patience); } return false; }
    if (this.home) return true;
    this.home = true;
    this.free = false;
    if (this.calm) { this.jump(false); return true; }
    const { door } = this;
    const here = toDoor(door, this.spot());
    const points = [here];
    if (here.z < -PASSAGE - 16) points.push({ x: here.x * 0.25, y: Math.max(5, Math.min(here.y, 9)), z: -PASSAGE - 11 });
    for (const point of [{ x: 0, y: 1.7, z: -PASSAGE - 0.5 }, { x: 0, y: 1.5, z: -7 }, { x: 0, y: 1.5, z: -1.6 }]) if (point.z > here.z + 0.5) points.push(point);
    const gate = points.length - 1;
    points.push({ x: 0, y: 1.5, z: 0.4 }, { x: 0, y: 1.6, z: 2.4 });
    const path = points.map((point) => toHall(door, point));
    if (this.came === "air" && this.from) path.push(this.from);
    this.glide = new Glide(path, { gate });
    this.run.wake();
    return true;
  }

  // With reduced motion nobody is flown anywhere: the picture goes dark and comes back somewhere else.
  async jump(out) {
    const { door } = this;
    this.jumping = true;
    if (out) { await this.fetch(); if (!this.show || this.gone) { this.jumping = false; this.onHome?.(this.came); return; } }
    await this.fade?.(0, 1, 240);
    if (this.gone || !this.show) return;
    const { springs, size } = this.run;
    const at = out ? toHall(door, restingSpot(size.width / size.height, this.lens())) : this.from;
    this.put(at);
    springs.yaw.value = springs.yaw.goal = out ? door.yaw : 0;
    springs.pitch.value = springs.pitch.goal = out ? 0.08 : 0;
    this.swing = 0; this.speed = 0;
    if (!out) this.arrive();
    else { this.leave(true); springs.lens.land(); this.alone(true); this.show.start(); }
    this.jumping = false;
    this.run.wake();
    await this.fade?.(1, 0, 320);
  }

  // Through the door, one way or the other.
  leave(away) {
    if (this.away === away) return;
    this.away = away;
    const { lens } = this.run.springs;
    lens.goal = away ? this.lens() : 66;
    lens.time = 0.9;
    this.onAway?.(away);
  }
  // Back in the hall, on the way to your seat.
  arrive() {
    this.glide = null;
    this.home = false;
    this.returning = false;
    this.leave(false);
    if (this.calm) { this.alone(false); this.show?.stop(); this.later(); }
    this.onHome?.(this.came);
  }
  alone(on) {
    if (Boolean(this.isAlone) === on) return;
    this.isAlone = on;
    // The show may be too much for full sharpness. That says nothing about the hall.
    if (on) this.ratio = this.run.ratio;
    else if (this.ratio && this.ratio !== this.run.ratio) this.run.scale(this.ratio);
    this.onAlone?.(on);
  }

  /* Every step of the drawing loop. */

  // Moves you along the way. False when you fly yourself.
  carry(delta) {
    const { glide, run, door } = this;
    if (this.jumping) return true;
    if (!glide) return false;
    const { flight, springs } = run;
    const here = toDoor(door, this.spot());
    const outside = here.z < -PASSAGE;
    // Whoever takes over the controls out there has them.
    if (this.away && !this.home && (flight.side || flight.up || flight.ahead) && outside) { this.glide = null; return false; }
    const pace = outside ? { fast: this.home ? 44 : 25, push: this.home ? 24 : 9 } : { fast: 6.4, push: 6 };
    if (!this.away && here.z > 6) pace.fast = 9;
    // On the way home, slow down in time for the passage.
    if (outside && this.home) pace.fast = Math.min(pace.fast, Math.sqrt(40 + 2 * 20 * Math.max(0, -PASSAGE - here.z)));
    const next = glide.step(delta, { ...pace, open: this.swing > 0.62 });
    this.put(next);
    if (!this.free) {
      const show = this.away && !this.home && outside;
      const to = show ? toHall(door, { x: 0, y: 14, z: SCREEN.z }) : glide.at(glide.along + (here.z > 3 || this.home ? 5 : 8));
      const [dx, dy, dz] = [to.x - next.x, to.y - next.y, to.z - next.z];
      if (Math.hypot(dx, dz) > 0.4) {
        const ease = 1 - Math.exp(-delta * (this.home ? 5 : 3.4));
        const yaw = springs.yaw.value + turned(springs.yaw.value, Math.atan2(-dx, -dz)) * ease;
        const pitch = springs.pitch.value + (between(-0.6, 0.6, Math.atan2(dy, Math.hypot(dx, dz))) - springs.pitch.value) * ease;
        springs.yaw.value = springs.yaw.goal = yaw; springs.pitch.value = springs.pitch.goal = pitch;
        springs.yaw.speed = 0; springs.pitch.speed = 0;
      }
    }
    flight.speed = [0, 0, 0];
    if (glide.done) this.glide = null;
    return true;
  }
  // The view was turned by hand.
  nudge(yaw, pitch) {
    if (!this.away || this.home || !this.glide) return;
    this.looked = (this.looked || 0) + Math.hypot(yaw, pitch);
    if (this.looked > 0.12) this.free = true;
  }
  // Where a step may take you, near a door and behind it.
  inside(from, to, keep, delta) {
    if (!this.door || !this.show) return keep;
    if (!this.away && toDoor(this.door, from).z >= 0 && !(this.swing > 0.7)) return keep;
    return passDoor(this.door, from, to, keep, this.swing > 0.7, delta);
  }

  step(delta) {
    const { run } = this;
    if (!this.doors.length || this.jumping) return Boolean(this.jumping);
    const here = this.spot();
    let near = false;
    if (run.flight && !this.away && !this.glide) {
      const { door, far } = nearest(this.doors, here);
      near = far < FETCH;
      if (near) { if (!this.swing) this.choose(door); this.fetch(); }
      if (this.calm && far < 1.7) { this.go(door, "air"); this.from = toHall(door, { x: 0, y: 1.6, z: 3.4 }); return true; }
    }
    const { door, show } = this;
    if (!door || !show) return Boolean(this.glide);
    const at = toDoor(door, here);
    const far = Math.hypot(at.x, at.y - door.height / 2, at.z);

    if (this.swing > 0.3 && this.away !== at.z < 0) {
      if (this.away) this.returning = this.came === "seat";
      else if (!this.glide) { this.came = "air"; this.from = toHall(door, { x: 0, y: 1.7, z: 3 }); }
      this.home = false;
      this.leave(at.z < 0);
    }
    if (this.returning && at.z > 0.9) this.arrive();

    // Open while somebody comes or goes, shut behind them.
    if (this.calm) this.wanted = false;
    else if (this.away) this.wanted = this.home || at.z > -6;
    else this.wanted = Boolean(this.glide) || this.returning || (Boolean(run.flight) && far < (this.swing > 0.1 ? LEAVE : OPEN));
    const goal = this.wanted ? 1 : 0;
    if (this.swing !== goal || this.speed) {
      this.speed += ((goal - this.swing) * 22 - this.speed * 9.4) * delta;
      this.swing = between(0, 1, this.swing + this.speed * delta);
      if (Math.abs(goal - this.swing) < 0.002 && Math.abs(this.speed) < 0.02) { this.swing = goal; this.speed = 0; }
      this.leaf(this.swing);
      if (!this.swing && !goal && !this.away) show.stop();
    }
    const on = this.away || this.swing > 0;
    if (on || this.wanted) this.stay(); else if (!near && !this.resting) this.later();
    if (!this.calm) this.alone(this.away && this.swing === 0);
    if (on) {
      show.start();
      if (this.away && !this.glide && !this.calm && at.z < -PASSAGE - 4) {
        // Never quite still, like a camera on a crane.
        const t = run.shared.uTime.value;
        this.put({ x: here.x + Math.cos(t * 0.23) * 0.5 * delta, y: here.y + Math.sin(t * 0.37) * 0.3 * delta, z: here.z + Math.sin(t * 0.29) * 0.4 * delta });
      }
      show.step(delta, at, { swing: this.swing, away: this.away });
    }
    return on || Boolean(this.glide);
  }

  /* Drawing. */

  side() {
    const { camera } = this.run;
    const { z } = toDoor(this.door, camera.position);
    if (Math.abs(z + 0.046) > SILL) return z < -0.046;
    return Math.cos(camera.rotation.y - this.door.yaw) > 0;
  }
  sight() {
    const { door, run: { camera }, view } = this;
    const { x, y, z } = toDoor(door, camera.position);
    view.position.set(x, y, z);
    view.rotation.set(camera.rotation.x, camera.rotation.y - door.yaw, 0);
    view.fov = camera.fov; view.aspect = camera.aspect;
    view.projectionMatrix.copy(camera.projectionMatrix);
    view.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    view.updateMatrixWorld();
    return view;
  }
  // The part of the window the doorway takes up, or nothing when it is out of sight.
  frame() {
    const { door, view, run: { size } } = this;
    let [left, right, low, high] = [1, -1, 1, -1];
    let behind = 0;
    const point = new Vector4();
    for (const x of [-0.5, 0.5]) for (const y of [0, 1]) {
      point.set(x * door.width, y * door.height, -0.046, 1).applyMatrix4(view.matrixWorldInverse).applyMatrix4(view.projectionMatrix);
      if (point.w <= 0.02) { behind += 1; continue; }
      left = Math.min(left, point.x / point.w); right = Math.max(right, point.x / point.w);
      low = Math.min(low, point.y / point.w); high = Math.max(high, point.y / point.w);
    }
    if (behind === 4) return null;
    if (behind) [left, right, low, high] = [-1, 1, -1, 1];
    [left, right, low, high] = [left, right, low, high].map((value) => between(-1, 1, value));
    if (right - left < 0.001 || high - low < 0.001) return null;
    const [x0, x1] = [Math.max(0, Math.floor((left * 0.5 + 0.5) * size.width) - 2), Math.min(size.width, Math.ceil((right * 0.5 + 0.5) * size.width) + 2)];
    const [y0, y1] = [Math.max(0, Math.floor((low * 0.5 + 0.5) * size.height) - 2), Math.min(size.height, Math.ceil((high * 0.5 + 0.5) * size.height) + 2)];
    return this.box.set(x0, y0, x1 - x0, y1 - y0);
  }
  // Only the far side. True if that was the whole picture.
  drawAlone() {
    if (!this.show || !this.isAlone) return false;
    const { run, show } = this;
    run.friends.carry(run.flight ? run.camera.position : null, run.camera.rotation.y);
    show.look({ through: false, gap: false });
    run.renderer.render(show.scene, this.sight());
    this.guests();
    show.place(this.view, run.size);
    return true;
  }
  // Both sides at once, through the open door.
  drawBoth() {
    const { run, show, mask } = this;
    if (!show || (!this.away && !this.swing)) return false;
    const { renderer, scene, camera } = run;
    const view = this.sight();
    const beyond = this.side();
    const box = this.swing > 0 ? this.frame() : null;
    show.look({ through: !beyond, gap: beyond && this.swing > 0 });
    mask.visible = !beyond && this.swing > 0;
    show.spill.visible = this.swing > 0;
    const [first, second] = beyond ? [[scene, camera], [show.scene, view]] : [[show.scene, view], [scene, camera]];
    if (box) {
      renderer.setScissorTest(true);
      renderer.setScissor(box);
      renderer.render(...first);
      renderer.setScissorTest(false);
    }
    renderer.autoClear = !box;
    if (box) renderer.clearDepth();
    renderer.render(...second);
    renderer.autoClear = true;
    mask.visible = false;
    if (beyond) this.guests();
    // From the hall the big screen may only show inside the doorway, not through the film's own opening.
    show.place(view, run.size, beyond ? undefined : box);
    return true;
  }
  // Friends who came along. They belong to the hall's scene, so they are drawn from there.
  guests() {
    const { renderer, scene, camera, friends, shared } = this.run;
    if (!friends.shown) return;
    const { uHouse, uGlow } = shared;
    const [house, glow] = [uHouse.value, uGlow.value];
    uHouse.value = 0.9; uGlow.value = 0;
    friends.mesh.visible = true;
    friends.mesh.layers.enable(2);
    camera.layers.set(2);
    renderer.autoClear = false;
    renderer.render(scene, camera);
    renderer.autoClear = true;
    camera.layers.set(0);
    uHouse.value = house; uGlow.value = glow;
  }

  /* Friends in the same showing. */

  // Where you are and look, in words the others understand.
  said(at, yaw) { return this.away ? { at: tell(toDoor(this.door, { x: at[0], y: at[1], z: at[2] })), yaw: turned(this.door.yaw, yaw) } : { at, yaw }; }
  // A friend behind the door stands behind yours too, whichever one they took.
  friend(at, yaw) {
    if (!isBehind(at)) return { at: at ? { x: at[0], y: at[1], z: at[2] } : null, yaw };
    const door = this.door || this.doors[0];
    return { at: toHall(door, heard(at)), yaw: turned(0, yaw + door.yaw) };
  }

  mute() { this.show?.video.toggle(); }
}

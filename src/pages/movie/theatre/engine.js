import { BufferAttribute, CanvasTexture, LinearFilter, HalfFloatType, LinearMipmapLinearFilter, Mesh, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Raycaster, Scene, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget } from "three";
import { tv } from "@/lib/tv";
import { buildRoom } from "@/pages/movie/theatre/build";
import { plainZones } from "@/pages/movie/theatre/colors";
import { multiply } from "@/pages/movie/theatre/projection";
import { Corn, Friends } from "@/pages/movie/theatre/friends";
import { hallDepth, keepInside, seatView, wallOf } from "@/pages/movie/theatre/rooms";
import { createShared, LAMPS, opening, pictured, surface } from "@/pages/movie/theatre/surfaces";

/*
  Runs the hall: one camera on soft springs, one dimmer for every light, and a
  drawing loop that rests as soon as nothing moves. The canvas is see-through
  where the screen is, and onPlace hands out the camera after every drawing so
  the film's frame below can follow in the same moment.
*/
const TURN = Math.PI * 2;
const shortest = (from, to) => from + ((((to - from) % TURN) + TURN * 1.5) % TURN) - Math.PI;

// A critically damped spring: starts and stops softly, and can be sent
// somewhere else halfway without a jolt.
class Spring {
  constructor(value) { this.value = value; this.goal = value; this.speed = 0; this.time = 0.5; }
  step(delta) {
    const omega = 2 / Math.max(0.0001, this.time);
    const x = omega * delta;
    const fade = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    const change = this.value - this.goal;
    const push = (this.speed + omega * change) * delta;
    this.speed = (this.speed - omega * push) * fade;
    this.value = this.goal + (change + push) * fade;
    if (Math.abs(this.value - this.goal) < 0.00002 && Math.abs(this.speed) < 0.0002) { this.value = this.goal; this.speed = 0; return false; }
    return true;
  }
  land() { this.value = this.goal; this.speed = 0; }
}

// A lens that can shift sideways and up, so tall screens stay upright.
function lensUp(camera, { lens, shiftX, shiftY }, aspect) {
  camera.fov = lens;
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  const half = Math.tan((lens * Math.PI) / 360);
  camera.projectionMatrix.elements[8] = shiftX / (half * aspect);
  camera.projectionMatrix.elements[9] = shiftY / half;
}
function settleCamera(camera) {
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  camera.updateMatrixWorld();
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
}

export function deviceTier() {
  if (tv) return "light";
  const memory = navigator.deviceMemory || 8;
  const cores = navigator.hardwareConcurrency || 4;
  return memory <= 3 || cores <= 3 ? "light" : "full";
}

// How far the film's light is blurred over the window, in CSS pixels, and how much it is lifted after that.
export const blurOf = ({ width, height }) => Math.round(Math.max(120, Math.min(460, Math.hypot(width, height) * 0.25)));

export class RoomEngine {
  constructor(canvas, { calm = false, light = false, onPlace, onLost, onTier, onFly } = {}) {
    this.canvas = canvas;
    this.calm = calm;
    this.light = light;
    this.onPlace = onPlace;
    this.onFly = onFly;
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: "high-performance" });
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.sortObjects = true;
    this.onTier = onTier;
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(50, 16 / 9, 0.06, 400);
    this.camera.rotation.order = "YXZ";
    this.shared = createShared();
    this.corner = new Vector3();
    this.shared.uPixels = { value: 500 };
    this.rooms = new Map();
    this.springs = Object.fromEntries(["x", "y", "z", "yaw", "pitch", "lens", "shiftX", "shiftY", "lookYaw", "lookPitch", "house", "glow", "presence", "curtain", "ahead", "people", "openWidth", "openHeight", "openMiddle", "filmWidth", "filmHeight", "hangWidth", "hangHeight", "hangMiddle", "melt", "rays"].map((name) => [name, new Spring(0)]));
    this.springs.presence.value = this.springs.presence.goal = 1;
    this.drifting = false;
    this.flicker = false;
    this.ratio = 1;
    this.slow = 0;
    this.frame = 0;
    this.last = 0;
    this.lastDrawn = 0;
    this.lost = (event) => { event.preventDefault(); this.stop(); onLost?.(); };
    this.restored = () => { this.dirty = true; this.start(); };
    canvas.addEventListener("webglcontextlost", this.lost);
    canvas.addEventListener("webglcontextrestored", this.restored);
    const plate = new PlaneGeometry(1, 1);
    this.opening = new Mesh(plate, opening());
    this.opening.renderOrder = -3;
    // Black cloth that closes in around the picture, as real cinemas do it.
    const cloth = surface(this.shared, { tone: [0.012, 0.012, 0.012] });
    plate.setAttribute("shade", new BufferAttribute(new Float32Array([1, 1, 1, 1]), 1));
    this.masks = Array.from({ length: 4 }, () => new Mesh(plate, cloth));
    // The same screen with a still on it, only for the small preview of a seat.
    this.still = new Mesh(new PlaneGeometry(1, 1), pictured(this.shared));
    this.still.visible = false;
    this.scene.add(this.opening, this.still, ...this.masks);
    // The friends you watch with, see friends.js.
    this.friends = new Friends(this.shared, { calm, fine: !light });
    this.corn = new Corn(this.shared);
    this.scene.add(this.friends.mesh, this.corn.mesh);
    this.party = [];
    // What is behind the exit doors, see stadium/doorway.js.
    this.beyond = null;
    // The longest wait between two pictures while friends are in the hall, 0 for none.
    this.lively = 0;
    this.peek = new PerspectiveCamera(50, 16 / 9, 0.06, 400);
    this.peek.rotation.order = "YXZ";
    this.above = new OrthographicCamera(-1, 1, 1, -1, 0.1, 80);
    this.above.rotation.x = -Math.PI / 2;
    this.above.layers.set(1);
    this.ray = new Raycaster();
    this.point = new Vector2();
    this.hot = [];
    this.zones = plainZones();
    this.tick = this.tick.bind(this);
  }

  resize(width, height, density = window.devicePixelRatio || 1) {
    if (!width || !height) return;
    this.size = { width, height };
    // As sharp as the display, up to about six and a half million points a picture.
    this.density = Math.min(density, Math.max(1, Math.min(2, Math.sqrt(6.5e6 / (width * height)))));
    // A small screen never drops so far that edges turn to steps.
    this.least = width < 900 ? 0.7 : 0.5;
    this.renderer.setPixelRatio(this.density * this.ratio * (this.light ? 0.75 : 1));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.shared.uPixels.value = this.renderer.getDrawingBufferSize(new Vector2()).y / 2;
    this.wake();
  }

  show(room) {
    this.room = room;
    // Building a hall takes a moment, which says nothing about how fast it draws.
    this.seen = -45; this.slow = 16;
    const { shared } = this;
    if (!this.rooms.has(room.id)) {
      const built = buildRoom(room, shared, !this.light);
      this.rooms.set(room.id, built);
      this.scene.add(built.group);
      built.casts = [];
      built.group.traverse((mesh) => { if (mesh.userData.height) { mesh.layers.enable(1); built.casts.push(mesh); } });
    }
    for (const [id, built] of this.rooms) built.group.visible = id === room.id;
    const { lamps, lampColor, ambient, down, downEdge } = this.rooms.get(room.id);
    this.seating = this.rooms.get(room.id).seating;
    this.hot = []; this.preview(null);
    this.crowd(this.party);
    shared.uDown.value.set(...down);
    shared.uDownEdge.value.set(...downEdge);
    shared.uLamp.value.forEach((slot, index) => slot.set(...(index < Math.min(LAMPS, lamps.length) ? lamps[index] : [0, 0, 0, 0])));
    shared.uLampColor.value.set(...lampColor);
    shared.uAmbient.value = ambient;
    const { width, height, bottom, middle } = wallOf(room);
    const { wall } = this.rooms.get(room.id).group.userData;
    this.masks.forEach((mask) => { mask.material = wall; });
    this.opening.scale.set(width, height, 1);
    this.opening.position.set(0, middle, 0);
    this.still.position.copy(this.opening.position);
    this.screen = { width, height, bottom, middle };
    this.beyond?.enter(room, this.rooms.get(room.id).group.userData.doors);
    this.wake();
  }

  // Who sits in this hall with you. Their seats are theirs, no drawn guest stays in them.
  // A handful of popcorn from somebody's hand. Without a place it leaves from their head.
  toss(by, from, yaw, pitch) {
    const start = from || this.friends.where(by);
    if (!start) return;
    this.corn.toss(start, yaw, pitch, by);
    this.wake();
  }
  crowd(people) {
    this.party = people;
    if (!this.room) return;
    const here = people.filter((person) => person.hall === this.room.id);
    this.friends.set(this.room, here);
    this.seating.reserve(here);
    this.shaded = "";
    this.wake();
  }

  // The same hall with its screen in another shape.
  reshape(room) { if (this.room?.id === room.id) { this.room = room; this.wake(); } }

  aim({ eye, yaw, pitch, lens, shiftX = 0, shiftY = 0 }, { time = 0.75, instant = false } = {}) {
    const { x, y, z, yaw: turn, pitch: nod, lens: zoom } = this.springs;
    const { shiftX: across, shiftY: up } = this.springs;
    [[x, eye.x], [y, eye.y], [z, eye.z], [nod, pitch], [zoom, lens], [across, shiftX], [up, shiftY]].forEach(([spring, goal]) => { spring.goal = goal; spring.time = time; });
    turn.goal = shortest(turn.value, yaw);
    turn.time = time;
    if (instant) [x, y, z, turn, nod, zoom, across, up].forEach((spring) => spring.land());
    this.wake();
  }

  // A drag moves the view straight away, letting go eases it out.
  look(yaw, pitch, { held = false, time = 0.12 } = {}) {
    const { lookYaw, lookPitch } = this.springs;
    lookYaw.goal = yaw; lookPitch.goal = pitch;
    lookYaw.time = time; lookPitch.time = time;
    if (held) { lookYaw.time = 0.05; lookPitch.time = 0.05; }
    this.wake();
  }

  /* Flying. The springs are carried along, so landing glides from right here. */

  takeOff() {
    const { springs: s, camera } = this;
    const land = (spring, value) => { spring.value = value; spring.goal = value; spring.speed = 0; };
    land(s.x, camera.position.x); land(s.y, camera.position.y); land(s.z, camera.position.z);
    land(s.yaw, camera.rotation.y); land(s.pitch, camera.rotation.x); land(s.lookYaw, 0); land(s.lookPitch, 0);
    this.drifting = false;
    s.lens.goal = 66; s.lens.time = 0.6; s.shiftX.goal = 0; s.shiftY.goal = 0; s.shiftX.time = 0.6; s.shiftY.time = 0.6;
    this.flight = { side: 0, up: 0, ahead: 0, speed: [0, 0, 0] };
    this.wake();
  }
  steer(side, up, ahead) { if (this.flight) { Object.assign(this.flight, { side, up, ahead }); this.wake(); } }
  turn(yaw, pitch) {
    if (!this.flight) return;
    const { springs: s } = this;
    s.yaw.goal = s.yaw.value += yaw;
    s.pitch.goal = s.pitch.value = Math.max(-1.45, Math.min(1.45, s.pitch.value + pitch));
    this.beyond?.nudge(yaw, pitch);
    this.wake();
  }
  touchDown() { this.flight = null; this.wake(); }
  fly(delta) {
    const { flight, springs: s } = this;
    if (!flight) return false;
    if (this.beyond?.carry(delta)) { this.onFly?.(); return true; }
    const pace = (this.beyond?.pace || 7.5) / Math.max(1, Math.hypot(flight.side, flight.up, flight.ahead));
    const [sin, cos] = [Math.sin(s.yaw.value), Math.cos(s.yaw.value)];
    const wanted = [(flight.side * cos - flight.ahead * sin) * pace, flight.up * pace * 0.8, (-flight.side * sin - flight.ahead * cos) * pace];
    const follow = 1 - Math.exp(-delta * 7);
    flight.speed = flight.speed.map((speed, index) => speed + (wanted[index] - speed) * follow);
    const from = { x: s.x.value, y: s.y.value, z: s.z.value };
    const to = { x: from.x + flight.speed[0] * delta, y: from.y + flight.speed[1] * delta, z: from.z + flight.speed[2] * delta };
    const keep = keepInside(this.room, to);
    const next = this.beyond ? this.beyond.inside(from, to, keep, delta) : keep;
    for (const name of ["x", "y", "z"]) { s[name].value = next[name]; s[name].goal = next[name]; s[name].speed = 0; }
    this.onFly?.();
    return Math.hypot(...flight.speed) > 0.01 || Boolean(flight.side || flight.up || flight.ahead);
  }

  set(values, { time = 1.2, instant = false } = {}) {
    Object.entries(values).forEach(([name, goal]) => {
      const spring = this.springs[name];
      spring.goal = goal; spring.time = this.calm ? 0.12 : time;
      if (instant) spring.land();
    });
    this.wake();
  }

  // A new picture on the screen. The light in the hall melts from the old one to it.
  picture({ zones, canvas, gain } = {}, { time = 0.9, instant = false } = {}) {
    if (!zones) return;
    const { shared, springs: { melt } } = this;
    if (this.coming) { this.settle(); }
    this.nextZones = zones;
    this.coming = true;
    if (canvas) {
      const texture = new CanvasTexture(canvas);
      texture.minFilter = LinearMipmapLinearFilter; texture.magFilter = LinearFilter;
      texture.generateMipmaps = true;
      shared.uPictureNext.value = texture;
      shared.uPictureGain.value.y = gain;
    }
    melt.value = 0; melt.speed = 0; melt.goal = 1; melt.time = this.calm ? 0.1 : time;
    if (instant) { melt.land(); this.settle(); }
    this.wake();
  }

  settle() {
    const { shared, springs: { melt } } = this;
    if (shared.uPicture.value !== shared.uPictureNext.value) shared.uPicture.value.dispose();
    shared.uPicture.value = shared.uPictureNext.value;
    shared.uPictureGain.value.x = shared.uPictureGain.value.y;
    this.zones = this.nextZones;
    melt.value = 0; melt.goal = 0; melt.speed = 0;
    this.coming = false;
    this.peeked = false;
  }

  paint() {
    const { uZone: { value }, uTime, uPictureMix } = this.shared;
    const t = uTime.value;
    const mix = this.coming ? this.springs.melt.value : 0;
    uPictureMix.value = mix;
    this.zones.forEach((zone, index) => {
      const next = this.coming ? this.nextZones[index] : zone;
      const breath = this.flicker && !this.calm ? 1 + 0.16 * Math.sin(t * 0.43 + index * 1.7) + 0.09 * Math.sin(t * 1.13 + index * 2.9) : 1;
      value[index].set(...zone.map((level, channel) => (level + (next[channel] - level) * mix) * breath));
    });
  }

  /* Pointing at things. x and y are in the pixels of the canvas. */

  aimRay(x, y) {
    this.ray.setFromCamera(this.point.set((x / this.size.width) * 2 - 1, 1 - (y / this.size.height) * 2), this.camera);
    return this.ray.ray;
  }
  pick(x, y) { if (!this.size) return null; this.aimRay(x, y); return this.seating.pick(this.ray); }
  // The exit door at this spot, unless a seat stands in front of it.
  pickDoor(x, y) {
    if (!this.size || !this.beyond) return null;
    const ray = this.aimRay(x, y);
    return this.beyond.at(ray, this.seating.reach(this.ray));
  }
  onScreen(x, y, margin = 0) {
    if (!this.size || !this.screen) return false;
    const { origin, direction } = this.aimRay(x, y);
    if (direction.z > -0.001) return false;
    const far = -origin.z / direction.z;
    const { openWidth, openHeight } = this.springs;
    return Math.abs(origin.x + direction.x * far) < openWidth.value / 2 + margin && Math.abs(origin.y + direction.y * far - this.springs.openMiddle.value) < openHeight.value / 2 + margin;
  }

  // The seat under the pointer lights up, the ones before it fade behind it.
  glow(choice) {
    let found = false;
    this.hot.forEach((seat) => { const same = Boolean(choice) && seat.row === choice.row && seat.seat === choice.seat; seat.goal = same ? 1 : 0; found ||= same; });
    if (choice && !found) {
      if (this.hot.length > 2) this.hot.sort((a, b) => b.value - a.value).pop();
      this.hot.push({ row: choice.row, seat: choice.seat, value: 0, goal: 1 });
    }
    this.wake();
  }
  warm(delta) {
    let moving = false;
    this.hot.forEach((seat) => {
      const gap = seat.goal - seat.value;
      if (Math.abs(gap) < 0.004) { seat.value = seat.goal; return; }
      seat.value += gap * (1 - Math.exp(-delta * (seat.goal ? 16 : 7)));
      moving = true;
    });
    this.hot = this.hot.filter((seat) => seat.goal || seat.value);
    this.shared.uHot.value.forEach((slot, index) => { const seat = this.hot[index]; if (seat) slot.set(seat.row, seat.seat, seat.value); else slot.set(-9, -9, 0); });
    return moving;
  }

  // The view from a seat, drawn into a small canvas of its own.
  preview(choice, canvas = this.pane) {
    this.pane = canvas;
    this.peeking = choice && canvas ? choice : null;
    this.peeked = false;
    if (choice) this.wake();
  }
  drawPreview() {
    if (this.peeked || !this.peeking) return;
    const { pane, peek, renderer, shared, size } = this;
    const buffer = renderer.getDrawingBufferSize(this.point);
    const across = Math.min(pane.width, buffer.x); const up = Math.min(pane.height, buffer.y);
    if (!across || !up) return;
    const view = seatView(this.room, this.peeking, across / up, { lift: 0.07 });
    lensUp(peek, view, across / up);
    peek.position.set(view.eye.x, view.eye.y, view.eye.z);
    peek.rotation.set(view.pitch, view.yaw, 0);
    settleCamera(peek);
    const mine = shared.uMine.value.clone();
    const [house, glow, rays] = [shared.uHouse.value, shared.uGlow.value, shared.uRays.value];
    shared.uMine.value.x = this.peeking.row; shared.uMine.value.y = this.peeking.seat;
    shared.uMine.value.z = 0;
    shared.uRays.value = 0; shared.uHouse.value = 0.22; shared.uGlow.value = this.room.glow * 0.8;
    const hot = shared.uHot.value.map((slot) => slot.z);
    shared.uHot.value.forEach((slot) => { slot.z = 0; });
    this.opening.visible = false; this.still.visible = true;
    const ratio = renderer.getPixelRatio();
    renderer.setScissorTest(true);
    renderer.setViewport(0, 0, across / ratio, up / ratio);
    renderer.setScissor(0, 0, across / ratio, up / ratio);
    renderer.render(this.scene, peek);
    pane.getContext("2d", { alpha: false }).drawImage(renderer.domElement, 0, buffer.y - up, across, up, 0, 0, pane.width, pane.height);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, size.width, size.height);
    this.opening.visible = true; this.still.visible = false;
    shared.uMine.value.copy(mine);
    shared.uHouse.value = house; shared.uGlow.value = glow; shared.uRays.value = rays;
    shared.uHot.value.forEach((slot, index) => { slot.z = hot[index]; });
    this.peeked = true;
  }

  seat(choice) { const { value } = this.shared.uMine; value.x = choice ? choice.row : -9; value.y = choice ? choice.seat : -9; this.wake(); }

  wake() { this.dirty = true; if (this.running) this.schedule(); }
  start() { this.running = true; this.dirty = true; this.last = 0; this.schedule(); }
  stop() { this.running = false; cancelAnimationFrame(this.frame); this.frame = 0; }
  schedule() { if (!this.frame && this.running) this.frame = requestAnimationFrame(this.tick); }

  tick(now) {
    this.frame = 0;
    if (!this.running || !this.size) return;
    const gap = this.last ? now - this.last : 16;
    const delta = Math.min(0.05, gap / 1000);
    this.last = now;
    let moving = this.dirty;
    this.dirty = false;
    for (const spring of Object.values(this.springs)) if (spring.step(delta)) moving = true;
    if (this.fly(delta)) moving = true;
    if (this.beyond?.step(delta)) moving = true;
    if (this.warm(delta)) moving = true;
    if (this.friends.step(delta)) moving = true;
    if (this.corn.step(delta, this.room, () => this.friends.heads(), (head, kernel) => { this.friends.bonk(head.id); this.onBonk?.(head, kernel.by); })) moving = true;
    // People who eat and look around need a moving picture. Not while you watch the film.
    const lively = this.lively > 0 && !this.calm && this.friends.shown && this.springs.presence.value > 0.01 && now - this.lastDrawn > this.lively;
    if (this.coming && this.springs.melt.value === 1) this.settle();
    if (this.drifting && !this.calm) moving = true;
    // Colours breathe slowly while a film plays. Ten drawings a second are
    // plenty for that, the rest of the time the room costs nothing.
    const breathing = this.flicker && !this.calm && !this.light && this.springs.glow.value > 0.01 && this.springs.presence.value > 0.01;
    this.shared.uTime.value += delta;
    if (moving || (breathing && now - this.lastDrawn > 95) || lively) { this.draw(); this.lastDrawn = now; }
    if (moving) this.measure(gap);
    if (moving || breathing || (this.lively > 0 && !this.calm && this.friends.shown)) this.schedule(); else this.last = 0;
  }

  // The hall from straight above, how high everything stands. Drawn again only
  // when rows are lowered, people come or go, or you change seats.
  heights() {
    const { renderer, room, above, shared } = this;
    const { x, y, z, w } = shared.uMine.value;
    const key = [room.id, x, y, z.toFixed(2), w.toFixed(2)].join();
    if (key === this.shaded) return;
    this.shaded = key;
    const { width: wide, height: tall } = room.room;
    const depth = hallDepth(room);
    const across = this.light ? 768 : 1536;
    const down = Math.round((across * depth) / wide);
    if (this.map?.width !== across || this.map.height !== down) {
      this.map?.dispose();
      this.map = new WebGLRenderTarget(across, down, { type: HalfFloatType, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true });
    }
    Object.assign(above, { left: -wide / 2, right: wide / 2, top: depth / 2, bottom: -depth / 2 });
    above.position.set(0, 60, depth / 2);
    above.updateProjectionMatrix(); above.updateMatrixWorld();
    const { casts } = this.rooms.get(room.id);
    const skins = casts.map((mesh) => mesh.material);
    casts.forEach((mesh) => { mesh.material = mesh.userData.height; });
    renderer.setRenderTarget(this.map);
    renderer.render(this.scene, above);
    renderer.setRenderTarget(null);
    casts.forEach((mesh, index) => { mesh.material = skins[index]; });
    shared.uHeights.value = this.map.texture;
    shared.uHall.value.set(wide / 2, depth, tall, 1);
  }

  // If the device cannot keep up, draw fewer pixels rather than fewer frames.
  measure(gap) {
    if (gap > 250 || document.hidden) return;
    this.seen = (this.seen || 0) + 1;
    if (this.seen < 0) return;
    this.slow = this.slow * 0.94 + gap * 0.06;
    // After a busy moment on the device the picture may get sharp again, twice at most.
    if (this.seen > 240 && this.slow < 17.6 && this.ratio < 1 && (this.raised || 0) < 2) { this.raised = (this.raised || 0) + 1; this.scale(Math.min(1, this.ratio * 1.25)); return; }
    if (this.seen < 50 || this.slow < 23 || this.ratio <= this.least) return;
    this.scale(Math.max(this.least, this.ratio * 0.8));
  }
  scale(ratio) {
    this.ratio = ratio;
    this.seen = 0;
    this.slow = 16;
    this.resize(this.size.width, this.size.height, this.density);
    this.onTier?.(this.ratio);
  }

  draw() {
    const { springs: s, camera, shared } = this;
    const t = shared.uTime.value;
    const sway = this.drifting && !this.calm ? 1 : 0;
    camera.position.set(s.x.value + sway * Math.sin(t * 0.11) * 0.35, s.y.value + sway * Math.sin(t * 0.083) * 0.12, s.z.value);
    camera.rotation.set(Math.max(-1.45, Math.min(1.45, s.pitch.value + s.lookPitch.value)), s.yaw.value + s.lookYaw.value + sway * Math.sin(t * 0.09) * 0.045, 0);
    lensUp(camera, { lens: s.lens.value, shiftX: s.shiftX.value, shiftY: s.shiftY.value }, this.size.width / this.size.height);
    settleCamera(camera);
    if (this.beyond?.drawAlone()) return;
    shared.uHouse.value = s.house.value;
    shared.uGlow.value = s.glow.value;
    shared.uPresence.value = Math.max(0, s.presence.value);
    shared.uRays.value = s.rays.value > 0.002 ? s.rays.value : 0;
    if (shared.uRays.value) this.frameFilm(s);
    shared.uCurtain.value = s.curtain.value;
    shared.uMine.value.z = Math.max(0, Math.min(2, s.ahead.value));
    shared.uMine.value.w = s.people.value;
    this.seating.people.visible = s.people.value > 0.001;
    this.friends.mesh.visible = s.presence.value > 0.01;
    this.corn.mesh.visible = this.friends.mesh.visible;
    // While you fly, your own body flies with you.
    this.friends.carry(this.flight ? camera.position : null, camera.rotation.y);
    this.seating.sort(camera.position);
    shared.uScreen.value.set(s.openWidth.value, s.openHeight.value, s.openMiddle.value);
    this.heights();
    this.paint();
    this.mask(s.openWidth.value, s.openHeight.value, s.openMiddle.value);
    this.drawPreview();
    if (!this.beyond?.drawBoth()) this.renderer.render(this.scene, camera);
    this.onPlace?.(multiply(camera.projectionMatrix.elements, camera.matrixWorldInverse.elements), this.size);
    this.onEars?.(camera.position, camera.rotation.y, camera.rotation.x);
  }

  floor() { const { floor } = this.rooms.get(this.room?.id)?.group.userData || {}; return floor && { ...floor, eye: this.camera.position }; }

  // Where the film lies in the window, for the light it throws.
  frameFilm(s) {
    const { camera, shared, canvas, size } = this;
    const [across, up, at] = [s.openWidth.value / 2, s.openHeight.value / 2, s.openMiddle.value];
    const { x: w, y: h } = { x: canvas.width, y: canvas.height };
    let [left, right, low, high, seen] = [Infinity, -Infinity, Infinity, -Infinity, 0];
    // A few points along the edges, so a screen half behind you still counts.
    for (let i = 0; i <= 8; i += 1) for (let j = 0; j <= 4; j += 1) {
      this.corner.set(-across + (across * i) / 4, at - up + (up * j) / 2, 0).applyMatrix4(camera.matrixWorldInverse);
      if (this.corner.z > -0.2) continue;
      this.corner.applyMatrix4(camera.projectionMatrix);
      const [x, y] = [Math.max(0, Math.min(w, (this.corner.x * 0.5 + 0.5) * w)), Math.max(0, Math.min(h, (this.corner.y * 0.5 + 0.5) * h))];
      left = Math.min(left, x); right = Math.max(right, x); low = Math.min(low, y); high = Math.max(high, y); seen += 1;
    }
    if (!seen || right - left < 2 || high - low < 2) { shared.uFilm.value.set(-1e6, -1e6, 1, 1); return; }
    shared.uFilm.value.set((left + right) / 2, (low + high) / 2, (right - left) / 2, (high - low) / 2);
    shared.uFilmBlur.value = blurOf(size) * (w / size.width);
  }

  mask(across, up, at) {
    const { width, height, bottom, middle } = this.screen;
    const { uZoneArea, uZoneAt } = this.shared;
    this.still.scale.set(across, up, 1);
    this.still.position.y = at;
    uZoneArea.value = (across * up) / 6;
    uZoneAt.value.forEach((slot, index) => slot.set(((index % 3) - 1) * (across / 3), at + up * (index < 3 ? 0.25 : -0.25), 0));
    const side = Math.max(0, (width - across) / 2);
    const above = Math.max(0, bottom + height - at - up / 2);
    const below = Math.max(0, at - up / 2 - bottom);
    const lay = (mesh, w, h, x, y) => { mesh.visible = w > 0.002 && h > 0.002; mesh.scale.set(w, h, 1); mesh.position.set(x, y, 0.012); };
    lay(this.masks[0], side, height, -(width - side) / 2, middle);
    lay(this.masks[1], side, height, (width - side) / 2, middle);
    lay(this.masks[2], width, above, 0, bottom + height - above / 2);
    lay(this.masks[3], width, below, 0, bottom + below / 2);
  }

  dispose() {
    this.stop();
    this.beyond?.dispose();
    this.canvas.removeEventListener("webglcontextlost", this.lost);
    this.canvas.removeEventListener("webglcontextrestored", this.restored);
    this.scene.traverse((node) => { node.geometry?.dispose(); node.material?.dispose?.(); });
    this.map?.dispose();
    this.friends.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

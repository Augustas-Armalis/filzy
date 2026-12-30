import { BufferAttribute, CanvasTexture, LinearFilter, HalfFloatType, LinearMipmapLinearFilter, Mesh, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Raycaster, Scene, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget } from "three";
import { tv } from "@/lib/tv";
import { buildRoom } from "@/pages/movie/theatre/build";
import { plainZones } from "@/pages/movie/theatre/colors";
import { multiply } from "@/pages/movie/theatre/projection";
import { Friends } from "@/pages/movie/theatre/friends";
import { Throws } from "@/pages/movie/theatre/throws";
import { boothView, hallDepth, inBooth, keepInside, seatView, wallOf } from "@/pages/movie/theatre/rooms";
import { createSheet } from "@/pages/movie/theatre/sheet";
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

// The film's light is a very wide blur of the film. A browser stops a blur at about
// 520 real pixels, half as far on a sharp display, so it takes a few in a row to
// reach the far side of the window. "all" is how wide they are together, in CSS
// pixels. A second row of them joins in when you turn away and only a slice of the
// film is left in the window.
export const LIFT = 2.1;
// The film's light when the screen has just left the picture, as much as its last sliver gave.
const FAINT = 0.3;
export const blurOf = ({ width, height }, sharp = globalThis.devicePixelRatio || 1) => {
  const cap = 515 / Math.max(1, sharp);
  const goal = Math.max(130, Math.min(740, Math.hypot(width, height) * 0.27));
  const count = Math.max(1, Math.min(4, Math.ceil((goal / cap) ** 2 - 0.15)));
  const step = Math.round(Math.min(cap, goal / Math.sqrt(count)));
  return { step, count, all: step * Math.sqrt(count) };
};

export class RoomEngine {
  constructor(canvas, { calm = false, light = false, onPlace, onLost, onTier, onFly, onBooth, onTarget } = {}) {
    this.canvas = canvas;
    this.calm = calm;
    this.light = light;
    this.onPlace = onPlace;
    this.onFly = onFly;
    this.onBooth = onBooth;
    this.onTarget = onTarget;
    this.booth = false;
    this.reeling = false;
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
    this.springs = Object.fromEntries(["x", "y", "z", "yaw", "pitch", "lens", "shiftX", "shiftY", "lookYaw", "lookPitch", "house", "glow", "presence", "curtain", "ahead", "people", "openWidth", "openHeight", "openMiddle", "filmWidth", "filmHeight", "melt", "rays", "kickYaw", "kickPitch"].map((name) => [name, new Spring(0)]));
    this.springs.presence.value = this.springs.presence.goal = 1;
    this.springs.kickYaw.time = this.springs.kickPitch.time = 0.22;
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
    this.sheet = createSheet();
    this.sheet.onDraw = () => this.wake();
    this.cursor = null;
    this.scene.add(this.opening, this.still, ...this.masks, this.sheet.mesh);
    // The friends you watch with, see friends.js.
    this.friends = new Friends(this.shared, { calm, fine: !light });
    this.throws = new Throws(this.shared);
    this.scene.add(this.friends.mesh, this.throws.group);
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

  // Builds a hall if it is not there yet. The last few stay, older ones make room.
  ready(room) {
    if (this.rooms.has(room.key)) return;
    const built = buildRoom(room, this.shared, !this.light);
    built.casts = [];
    built.group.visible = false;
    built.group.traverse((mesh) => { if (mesh.userData.height) { mesh.layers.enable(1); built.casts.push(mesh); } });
    this.rooms.set(room.key, built);
    this.scene.add(built.group);
    for (const [key, old] of this.rooms) {
      if (this.rooms.size <= (this.light ? 2 : 6)) break;
      if (key === this.room?.key || key === room.key) continue;
      this.scene.remove(old.group);
      old.group.userData.booth?.dispose();
      old.group.traverse((node) => { node.geometry?.dispose(); node.material?.dispose?.(); });
      this.rooms.delete(key);
    }
  }

  show(room) {
    this.room = room;
    // Building a hall takes a moment, which says nothing about how fast it draws.
    this.seen = -45; this.slow = 16;
    const { shared } = this;
    this.ready(room);
    for (const [key, built] of this.rooms) built.group.visible = key === room.key;
    const { lamps, lampColor, ambient, down, downEdge } = this.rooms.get(room.key);
    this.seating = this.rooms.get(room.key).seating;
    this.hot = []; this.preview(null);
    this.crowd(this.party);
    shared.uDown.value.set(...down);
    shared.uDownEdge.value.set(...downEdge);
    shared.uLamp.value.forEach((slot, index) => slot.set(...(index < Math.min(LAMPS, lamps.length) ? lamps[index] : [0, 0, 0, 0])));
    shared.uLampColor.value.set(...lampColor);
    shared.uAmbient.value = ambient;
    const { width, height, bottom, middle } = wallOf(room);
    const { wall, floor } = this.rooms.get(room.key).group.userData;
    this.laid = floor;
    this.polish(this.shiny);
    this.masks.forEach((mask) => { mask.material = wall; });
    this.opening.scale.set(width, height, 1);
    this.opening.position.set(0, middle, 0);
    this.still.position.copy(this.opening.position);
    this.screen = { width, height, bottom, middle };
    this.beyond?.enter(room, this.rooms.get(room.key).group.userData.doors);
    this.wake();
  }

  // The black mirror in front of the screen, or the carpet that lies there otherwise.
  polish(on = false) {
    this.shiny = on;
    if (!this.laid) return;
    const { half, high, deep, shiny, matte } = this.laid;
    shiny.visible = on;
    matte.visible = !on;
    this.shared.uPolished.value.set(half, high, on ? deep : -100);
    this.shaded = "";
    this.wake();
  }

  // Something thrown by somebody, see throws.js. Without a place it leaves from their head.
  toss(by, from, yaw, pitch, kind = 0, own = false) {
    const start = from || this.friends.where(by);
    if (!start) return;
    this.friends.fling(by, kind);
    this.throws.toss({ from: start, yaw, pitch, by, kind, own, out: Boolean(this.beyond?.isOut(start)) });
    this.wake();
  }
  // Who sits in this hall with you. Their seats are theirs, no drawn guest stays in them.
  crowd(people) {
    this.party = people;
    if (!this.room) return;
    const here = people.filter((person) => person.hall === this.room.id);
    this.friends.set(this.room, here);
    this.seating.reserve(here);
    this.shaded = "";
    this.wake();
  }

  // The same hall with its screen in another shape, which can take a taller hall.
  reshape(room) {
    if (this.room?.id !== room.id) return;
    if (this.room.key === room.key) { this.room = room; this.wake(); return; }
    this.show(room);
  }

  aim({ eye, yaw, pitch, lens, shiftX = 0, shiftY = 0 }, { time = 0.75, instant = false } = {}) {
    const { x, y, z, yaw: turn, pitch: nod, lens: zoom } = this.springs;
    const { shiftX: across, shiftY: up } = this.springs;
    // On the way down into a seat only the end of the way changes.
    if (this.glide && !instant) { this.glideTo({ eye, yaw, pitch, lens, shiftX, shiftY }); return; }
    this.glide = null;
    [[x, eye.x], [y, eye.y], [z, eye.z], [nod, pitch], [zoom, lens], [across, shiftX], [up, shiftY]].forEach(([spring, goal]) => { spring.goal = goal; spring.time = time; });
    turn.goal = shortest(turn.value, yaw);
    turn.time = time;
    if (instant) [x, y, z, turn, nod, zoom, across, up].forEach((spring) => spring.land());
    this.wake();
  }

  // In your seat with the mouse held: the dot works as it does while you fly.
  gaze(on) { if (Boolean(this.gazing) === on) return; this.gazing = on; this.gazed = null; this.gazedAt = 0; this.wake(); }
  // A drag moves the view straight away, letting go eases it out.
  look(yaw, pitch, { held = false, time = 0.12 } = {}) {
    const { lookYaw, lookPitch } = this.springs;
    lookYaw.goal = yaw; lookPitch.goal = pitch;
    lookYaw.time = time; lookPitch.time = time;
    if (held) { lookYaw.time = 0.05; lookPitch.time = 0.05; }
    this.wake();
  }

  /* Flying. The springs are carried along, so landing glides from right here. */

  /*
    Down into a seat in one move. The path keeps the speed you came with, stays
    above the backs of the chairs, turns you to the screen, and only at the end
    you sit down, sinking into the seat a little and coming back up.
  */
  sitDown() {
    if (this.calm) return;
    const { springs: s, camera } = this;
    const speed = this.flight ? this.flight.speed : [0, 0, 0];
    this.glide = {
      from: { x: camera.position.x, y: camera.position.y, z: camera.position.z, yaw: camera.rotation.y, pitch: camera.rotation.x, lens: s.lens.value, shiftX: s.shiftX.value, shiftY: s.shiftY.value },
      speed, to: null, at: 0, time: 1,
    };
    for (const name of ["lookYaw", "lookPitch"]) { s[name].value = 0; s[name].goal = 0; s[name].speed = 0; }
    this.flight = null; this.drifting = false;
    this.wake();
  }
  glideTo({ eye, yaw, pitch, lens, shiftX, shiftY }) {
    const { glide } = this;
    const { from } = glide;
    if (!glide.to) {
      const far = Math.hypot(eye.x - from.x, eye.y - from.y, eye.z - from.z);
      const turn = Math.abs(shortest(from.yaw, yaw) - from.yaw);
      glide.time = Math.max(1.15, Math.min(2.6, 0.95 + far * 0.055 + turn * 0.22));
      glide.arc = Math.min(1.5, far * 0.09);
    }
    glide.to = { x: eye.x, y: eye.y, z: eye.z, yaw: shortest(from.yaw, yaw), pitch, lens, shiftX, shiftY };
    this.wake();
  }
  down(delta) {
    const { glide, springs: s } = this;
    if (!glide?.to) return Boolean(glide);
    glide.at = Math.min(1, glide.at + delta / glide.time);
    const { from, to, speed, time, at } = glide;
    const put = (name, value) => { s[name].value = value; s[name].goal = value; s[name].speed = 0; };
    // The way across is done a little before you sit.
    const t = Math.min(1, at / 0.84);
    const ease = t * t * t * (t * (t * 6 - 15) + 10);
    const carry = t * (1 - t) ** 3 * 0.84 * time;
    const sit = Math.max(0, (at - 0.62) / 0.38);
    const low = 1 - (1 - sit) ** 3;
    put("x", from.x + (to.x - from.x) * ease + speed[0] * carry);
    put("z", from.z + (to.z - from.z) * ease + speed[2] * carry);
    put("y", from.y + (to.y - from.y) * ease + speed[1] * carry + glide.arc * Math.sin(Math.PI * t) ** 2 + 0.34 * ease * (1 - low) - 0.055 * Math.sin(Math.PI * Math.min(1, sit * 1.25)) * sit);
    put("yaw", from.yaw + (to.yaw - from.yaw) * ease);
    put("pitch", from.pitch + (to.pitch - from.pitch) * ease - 0.05 * Math.sin(Math.PI * sit) * (1 - sit));
    for (const name of ["lens", "shiftX", "shiftY"]) put(name, from[name] + (to[name] - from[name]) * ease);
    if (at === 1) { this.glide = null; for (const name of ["x", "y", "z", "yaw", "pitch"]) put(name, to[name]); }
    return true;
  }

  // Something hit you: your head goes with it for a moment.
  kick(side, up) { this.springs.kickYaw.speed += side; this.springs.kickPitch.speed += up; this.wake(); }

  takeOff() {
    const { springs: s, camera } = this;
    this.glide = null;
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
    this.wake();
  }
  // Closer or wider while you fly, with two fingers or the wheel.
  zoom(factor) {
    if (!this.flight) return;
    const { lens } = this.springs;
    lens.goal = Math.max(18, Math.min(104, lens.goal * factor)); lens.time = 0.16;
    this.wake();
  }
  // Straight into the projection booth, or back out in front of its window.
  jumpTo({ x, y, z, yaw, pitch }) {
    const { springs: s } = this;
    for (const [name, value] of Object.entries({ x, y, z, yaw, pitch, lookYaw: 0, lookPitch: 0 })) { s[name].value = value; s[name].goal = value; s[name].speed = 0; }
    if (this.flight) this.flight.speed = [0, 0, 0];
    this.wake();
  }
  toBooth(close) { this.reach = close ? 5.2 : undefined; this.jumpTo(boothView(this.room, close, close && this.camera.aspect < 1)); }
  fromBooth() { const { y } = boothView(this.room); this.jumpTo({ x: 0, y, z: hallDepth(this.room) - 1.5, yaw: 0, pitch: -0.2 }); }
  // Stay where you are, or take the seat you are headed for.
  touchDown() { this.flight = null; this.wake(); }
  fly(delta) {
    const { flight, springs: s } = this;
    if (!flight) return false;
    const pace = (this.beyond?.pace || (this.booth ? 3.4 : 7.5)) / Math.max(1, Math.hypot(flight.side, flight.up, flight.ahead));
    const [sin, cos] = [Math.sin(s.yaw.value), Math.cos(s.yaw.value)];
    const wanted = [(flight.side * cos - flight.ahead * sin) * pace, flight.up * pace * 0.8, (-flight.side * sin - flight.ahead * cos) * pace];
    const follow = 1 - Math.exp(-delta * 7);
    flight.speed = flight.speed.map((speed, index) => speed + (wanted[index] - speed) * follow);
    const from = { x: s.x.value, y: s.y.value, z: s.z.value };
    const to = { x: from.x + flight.speed[0] * delta, y: from.y + flight.speed[1] * delta, z: from.z + flight.speed[2] * delta };
    const keep = keepInside(this.room, to, this.beyond?.away ? null : from);
    // The exit doors at the back are right below the booth's window, so where you are decides, not how deep.
    const upstairs = !this.beyond?.away && inBooth(this.room, to, from);
    const next = this.beyond && !upstairs ? this.beyond.inside(from, to, keep, delta) : keep;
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

  /*
    The show's controls in the room: the desk in the booth, and the ones on the screen
    while you fly. "cursor" is a spot in the canvas, null for the dot in the middle,
    false for fingers, which point at nothing until they tap.
  */
  under(x = this.size?.width / 2, y = this.size?.height / 2) {
    if (!this.size || !(this.flight || this.gazing) || this.beyond?.away || !this.screen) return null;
    if (this.booth) {
      this.aimRay(x, y);
      const key = this.desk?.pick(this.ray, this.reach);
      if (key) return { ...key, where: "desk" };
      return this.onScreen(x, y) ? { id: "screen", where: "window" } : null;
    }
    const { origin, direction } = this.aimRay(x, y);
    if (direction.z > -0.001) return null;
    const spot = this.onWall(x, y);
    if (this.seating.reach(this.ray) < -origin.z / direction.z) return null;
    const box = this.sheet.pick(spot);
    if (box) return { ...box, where: "sheet" };
    return this.onScreen(x, y) ? { id: "screen", where: "screen" } : null;
  }
  tell(state) { this.told = state; this.sheet.show(state); if (this.booth) this.desk?.show(state); this.wake(); }
  // Bring the controls on the screen up for a moment, for a key you pressed or a tap.
  call(time = 2200) { this.called = performance.now() + time; this.wake(); }
  press({ id, where }) { (where === "desk" ? this.desk : this.sheet)?.press(id); this.wake(); }
  hold({ id, where }, value) { (where === "desk" ? this.desk : this.sheet)?.hold(id, value); this.wake(); }
  along({ id, where }, x = this.size.width / 2, y = this.size.height / 2) {
    this.aimRay(x, y);
    return where === "desk" ? this.desk?.along(id, this.ray) : this.sheet.along(id, this.onWall(x, y));
  }
  // How a slider lies in the window, from its low end to its high one, in pixels.
  track({ id, where }) {
    const ends = where === "desk" ? this.desk?.ends(id) : this.sheet.ends(id);
    if (!ends) return null;
    const [a, b] = ends.map((end) => end.project(this.camera));
    return [((b.x - a.x) / 2) * this.size.width, ((a.y - b.y) / 2) * this.size.height];
  }
  watchDot() {
    const now = performance.now();
    const { sheet, camera } = this;
    const { openWidth, openHeight, openMiddle } = this.springs;
    const flying = Boolean(this.flight || this.gazing) && !this.beyond?.away && this.screen;
    if (flying && !this.booth) { sheet.place(camera, { width: openWidth.value, bottom: openMiddle.value - openHeight.value / 2 }, camera.aspect < 1); sheet.mesh.updateMatrixWorld(); }
    const hit = flying && this.cursor !== false ? this.under(...(this.cursor || [])) : null;
    const { x, y } = this.cursor ? { x: this.cursor[0] * 0.002, y: this.cursor[1] * 0.002 } : { x: camera.rotation.y, y: camera.rotation.x };
    const moved = Math.abs(x - (this.gazed?.[0] ?? 9)) + Math.abs(y - (this.gazed?.[1] ?? 9)) > 0.0015;
    // A head that turns back to the film by itself asks for nothing.
    if (moved) { this.gazed = [x, y]; if (!this.settling) this.gazedAt = now; }
    const live = this.told?.running;
    const [on, near] = [hit && hit.where !== "desk" && hit.where !== "window", hit?.where === "sheet"];
    // While the film runs nothing lies on it, the booth has every control. A phone may ask with a tap.
    const want = Boolean(flying && !this.booth && !this.bare && !this.idle && (live ? this.told.tap && (this.holding || now < (this.called || 0)) : this.holding || now < (this.called || 0) || this.cursor === false || on));
    sheet.want(want);
    // A still picture is not drawn again by itself, so somebody has to look at the clock.
    window.clearTimeout(this.lapse);
    if (want && live) this.lapse = window.setTimeout(() => this.wake(), Math.max(120, Math.max(this.called || 0, this.gazedAt + 2400) - now + 40));
    sheet.aim(near ? hit.id : "", hit?.at);
    this.desk?.aim(hit?.where === "desk" && !hit.far ? hit.id : "");
    const target = hit ? `${hit.where}:${hit.id}:${hit.far ? "far" : ""}` : "";
    if (target !== this.target) { this.target = target; this.onTarget?.(hit); }
  }

  get desk() { return this.rooms.get(this.room?.key)?.group.userData.booth?.desk; }

  aimRay(x, y) {
    this.ray.setFromCamera(this.point.set((x / this.size.width) * 2 - 1, 1 - (y / this.size.height) * 2), this.camera);
    return this.ray.ray;
  }
  pick(x, y) { if (!this.size) return null; this.aimRay(x, y); return this.seating.pick(this.ray); }
  // Where a line from here through the window meets the wall of the screen, in metres.
  onWall(x, y) {
    const { origin, direction } = this.aimRay(x, y);
    const far = -origin.z / Math.min(direction.z, -0.001);
    return { x: origin.x + direction.x * far, y: origin.y + direction.y * far };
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
    if (this.down(delta)) moving = true;
    if (this.beyond?.step(delta)) moving = true;
    if (this.warm(delta)) moving = true;
    // The reels turn while something runs and you are there to see it.
    if (this.booth && this.reeling && !this.calm) { this.rooms.get(this.room.key)?.group.userData.booth?.turn(delta); moving = true; }
    if (this.booth && this.desk?.step(delta)) moving = true;
    if (this.sheet.step(delta, this.calm)) moving = true;
    if (this.friends.step(delta)) moving = true;
    if (this.room && this.throws.step(delta, this.room, this.camera, () => this.friends.heads(), (head, thing) => { this.friends.bonk(head.id, thing); this.onBonk?.(head, thing); }, (thing) => this.onLand?.(thing), this.beyond)) moving = true;
    // People who eat and look around need a moving picture. Not while you watch the film.
    const lively = this.lively > 0 && !this.calm && this.friends.shown && this.springs.presence.value > 0.01 && now - this.lastDrawn > this.lively;
    if (this.coming && this.springs.melt.value === 1) this.settle();
    if (this.drifting && !this.calm) moving = true;
    // Colours breathe slowly while a film plays. Ten drawings a second are
    // plenty for that, the rest of the time the room costs nothing.
    const breathing = this.flicker && !this.calm && !this.light && this.springs.glow.value > 0.01 && this.springs.presence.value > 0.01;
    this.shared.uTime.value += delta;
    if (moving || (breathing && now - this.lastDrawn > 95) || lively) { this.draw(); this.lastDrawn = now; this.onSeen?.(this.camera); }
    if (moving) this.measure(gap);
    if (moving || breathing || (this.lively > 0 && !this.calm && this.friends.shown)) this.schedule(); else this.last = 0;
  }

  // The hall from straight above, how high everything stands. Drawn again only
  // when rows are lowered, people come or go, or you change seats.
  heights() {
    const { renderer, room, above, shared } = this;
    const { x, y, z, w } = shared.uMine.value;
    const key = [room.key, x, y, z.toFixed(2), w.toFixed(2)].join();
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
    const { casts } = this.rooms.get(room.key);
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
    camera.rotation.set(Math.max(-1.45, Math.min(1.45, s.pitch.value + s.lookPitch.value + s.kickPitch.value)), s.yaw.value + s.lookYaw.value + s.kickYaw.value + sway * Math.sin(t * 0.09) * 0.045, 0);
    lensUp(camera, { lens: s.lens.value, shiftX: s.shiftX.value, shiftY: s.shiftY.value }, this.size.width / this.size.height);
    settleCamera(camera);
    if (this.beyond?.drawAlone()) return;
    camera.updateMatrixWorld();
    this.watchDot();
    // Seen from the hall the booth is only a glow behind its window.
    const upstairs = this.room && !this.beyond?.away ? camera.position.z - hallDepth(this.room) : -99;
    shared.uBooth.value = 0.1 + 0.9 * Math.max(0, Math.min(1, (upstairs + 3.5) / 3.5));
    if (this.booth !== upstairs > 0.2) { this.booth = upstairs > 0.2; if (this.booth && this.desk) { this.desk.onDraw = () => this.wake(); this.desk.show(this.told || {}); } this.onBooth?.(this.booth); }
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
    this.throws.group.visible = this.friends.mesh.visible;
    // While you fly, your own body flies with you.
    this.friends.carry(this.flight ? camera.position : null, camera.rotation.y, camera.rotation.x);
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

  floor() { const { floor } = this.rooms.get(this.room?.key)?.group.userData || {}; return floor && { ...floor, eye: this.camera.position }; }

  // Where the film lies in the window, for the light it throws.
  frameFilm(s) {
    const { camera, shared, canvas, size } = this;
    const [across, up, at] = [s.openWidth.value / 2, Math.min(s.openHeight.value, this.filmed?.height || Infinity) / 2, s.openMiddle.value];
    const { x: w, y: h } = { x: canvas.width, y: canvas.height };
    let [left, right, low, high, seen, off] = [Infinity, -Infinity, Infinity, -Infinity, 0, 9];
    // A few points along the edges, so a screen half behind you still counts.
    for (let i = 0; i <= 8; i += 1) for (let j = 0; j <= 4; j += 1) {
      this.corner.set(-across + (across * i) / 4, at - up + (up * j) / 2, 0).applyMatrix4(camera.matrixWorldInverse);
      if (this.corner.z > -0.2) continue;
      this.corner.applyMatrix4(camera.projectionMatrix);
      off = Math.min(off, Math.max(Math.abs(this.corner.x), Math.abs(this.corner.y)) - 1);
      const [x, y] = [Math.max(0, Math.min(w, (this.corner.x * 0.5 + 0.5) * w)), Math.max(0, Math.min(h, (this.corner.y * 0.5 + 0.5) * h))];
      left = Math.min(left, x); right = Math.max(right, x); low = Math.min(low, y); high = Math.max(high, y); seen += 1;
    }
    // With the screen out of sight the film shines from behind the whole picture instead, see layout() in Theatre.jsx.
    this.behind = !seen || right - left < w * 0.025 || high - low < h * 0.025;
    this.aside = 0;
    // It starts faint there and grows as you turn on, so the walls never change from one moment to the next.
    const turned = Math.max(0, Math.min(1, off / 0.9));
    shared.uFilmFade.value = FAINT + (1 - FAINT) * turned * turned * (3 - 2 * turned);
    if (this.behind) { shared.uFilmAside.value = 0; shared.uFilm.value.set(w / 2, h / 2, w / 2, h / 2); shared.uFilmRoom.value.set(w, h); shared.uFilmBlur.value = w / 3; shared.uFilmLift.value = 1.1; return; }
    // A sliver of film gives little light, so what there is is turned up.
    const share = ((right - left) * (high - low)) / (w * h);
    this.boost = Math.max(1, Math.min(7, 0.2 / share));
    this.aside = Math.max(0, Math.min(1, (0.42 - share) / 0.2));
    shared.uFilmFade.value = 1;
    shared.uFilmAside.value = this.aside;
    shared.uFilmLift.value = LIFT * this.boost;
    shared.uFilmRoom.value.set(w, h);
    shared.uFilm.value.set((left + right) / 2, (low + high) / 2, (right - left) / 2, (high - low) / 2);
    shared.uFilmBlur.value = blurOf(size).all * (w / size.width);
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
    window.clearTimeout(this.lapse);
    this.sheet.dispose();
    for (const { group } of this.rooms.values()) group.userData.booth?.dispose();
    this.canvas.removeEventListener("webglcontextlost", this.lost);
    this.canvas.removeEventListener("webglcontextrestored", this.restored);
    this.scene.traverse((node) => { node.geometry?.dispose(); node.material?.dispose?.(); });
    this.map?.dispose();
    this.friends.dispose(); this.throws.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

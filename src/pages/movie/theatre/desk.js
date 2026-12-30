import { CanvasTexture, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, PlaneGeometry, ShaderMaterial, Vector3 } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { formatRuntime } from "@/lib/movie";
import { mark, slab, word } from "@/pages/movie/theatre/marks";
import { Parts, shaded } from "@/pages/movie/theatre/parts";
import { CUTS } from "@/pages/movie/theatre/shapes";
import { FINISH } from "@/pages/movie/theatre/surfaces";

/*
  The desk in the projection booth, with real keys. You have to come close, aim at one
  and press: it goes down, clicks, and does what it says. Every key works the same show
  as the player outside, there is nothing on it that does nothing. "show" gets the state
  from Theatre.jsx, "pick" says which key lies under the pointer.
*/
export const REACH = 2.9;
const TILT = 0.19;
const DEEP = 1;
const LIFT = 0.046;
const TRAVEL = 0.03;

const sheet = (width, height) => {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const texture = new CanvasTexture(canvas);
  texture.minFilter = LinearMipmapLinearFilter; texture.magFilter = LinearFilter; texture.generateMipmaps = true; texture.anisotropy = 8;
  return { canvas, texture, ctx: canvas.getContext("2d"), width, height, key: "" };
};

// A key or a panel with something printed on it. "lit" makes the print and the key glow.
function printed(shared, lamps, map, tone) {
  return new ShaderMaterial({
    vertexShader: "varying vec2 vUv; varying vec3 vAt; varying vec3 vFace; void main() { vUv = uv; vec4 at = modelMatrix * vec4(position, 1.0); vAt = at.xyz; vFace = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * at; }",
    fragmentShader: `${FINISH} uniform sampler2D uMap; uniform vec3 uTone; uniform vec3 uLamps[4]; uniform float uLit; uniform float uBooth; varying vec2 vUv; varying vec3 vAt; varying vec3 vFace;
      void main() {
        vec3 face = normalize(vFace); vec3 eye = normalize(cameraPosition - vAt); float light = 0.3; float shine = 0.0;
        for (int i = 0; i < 4; i++) { vec3 to = uLamps[i] - vAt; float far = dot(to, to); vec3 way = to / sqrt(far); light += max(dot(face, way), 0.0) * 4.2 / (1.0 + far * 0.55); shine += pow(max(dot(face, normalize(way + eye)), 0.0), 60.0) * 0.6 / (1.0 + far); }
        vec4 ink = texture2D(uMap, vUv); vec3 print = pow(ink.rgb, vec3(2.2)) / max(ink.a, 0.001);
        vec3 base = uTone * light * vec3(1.0, 0.94, 0.86) + shine * 0.05;
        gl_FragColor = vec4(finish(mix(base, print * uLit, ink.a) * uBooth), 1.0); }`,
    uniforms: { uPresence: shared.uPresence, uTime: shared.uTime, uBooth: shared.uBooth, uMap: { value: map }, uTone: { value: new Vector3(...tone) }, uLamps: { value: lamps }, uLit: { value: 1 } },
  });
}

/* Where everything lies: metres from the middle of each of the three panels. */
const KEYS = {
  middle: [
    { id: "words", x: -1.03, y: 0.24, w: 0.3, h: 0.26, name: "Subtitles" },
    { id: "back", x: -0.6, y: 0.24, w: 0.38, h: 0.3, name: "Back 10", key: "←" },
    { id: "play", x: 0, y: 0.18, w: 0.68, h: 0.28, key: "K" },
    { id: "ahead", x: 0.6, y: 0.24, w: 0.38, h: 0.3, name: "Forward 10", key: "→" },
    { id: "sound", x: 1.03, y: 0.24, w: 0.3, h: 0.26, name: "Sound", key: "M" },
    { id: "volume", x: 0.1, y: 0.42, w: 0.48, h: 0.1, slides: true },
    { id: "seek", x: 0, y: -0.06, w: 2.3, h: 0.1, slides: true },
  ],
  left: [
    ...[0, 1, 2, 3, 4, 5].map((at) => ({ id: `reel:${at}`, x: -0.52 + (at % 3) * 0.52, y: at < 3 ? -0.27 : 0.06, w: 0.47, h: 0.27 })),
    { id: "before", x: -0.42, y: 0.35, w: 0.32, h: 0.2, name: "Before" },
    { id: "halt", x: 0, y: 0.35, w: 0.38, h: 0.2, name: "Trailer", key: "P" },
    { id: "next", x: 0.42, y: 0.35, w: 0.32, h: 0.2, name: "Next", key: "N" },
  ],
  right: [
    { id: "dim", x: -0.17, y: -0.3, w: 1, h: 0.1, slides: true },
    { id: "lights", x: 0.62, y: -0.3, w: 0.26, h: 0.22, name: "Lights", key: "L" },
    ...CUTS.map(({ id, label }, at) => ({ id: `shape:${id}`, x: -0.555 + at * 0.37, y: 0.03, w: 0.33, h: 0.2, text: label.replace(":1", "") })),
    { id: "boom", x: -0.555, y: 0.35, w: 0.33, h: 0.2, name: "Cinema sound" },
    { id: "gear", x: -0.185, y: 0.35, w: 0.33, h: 0.2, name: "Quality, servers" },
    { id: "full", x: 0.185, y: 0.35, w: 0.33, h: 0.2, name: "Full screen", key: "F" },
    { id: "hall", x: 0.555, y: 0.35, w: 0.33, h: 0.2, name: "Back to hall", key: "B" },
  ],
};
const WIDE = { middle: 2.62, left: 1.78, right: 1.78 };
const SCREEN = { x: 0, y: -0.31, w: 2.4, h: 0.26 };
const HEADS = { left: [["TRAILERS", -0.76, -0.45]], right: [["HALL LIGHTS", -0.7, -0.44], ["SCREEN", -0.73, -0.125]], middle: [["VOLUME", -0.38, 0.42]] };

export function buildDesk({ z, floor, shared, lamps, coat }) {
  const group = new Group();
  const controls = [];
  const hits = [];
  const waiting = new Map();
  const prints = [];
  let state = {};
  let aimed = "";

  for (const [name, turn] of [["middle", 0], ["left", 0.62], ["right", -0.62]]) {
    const wide = WIDE[name];
    const stand = new Group();
    const side = name === "middle" ? 0 : name === "left" ? -1 : 1;
    // The wings turn around the front corners of the middle.
    const reach = wide / 2 + 0.02;
    stand.position.set(side * (WIDE.middle / 2 + reach * Math.cos(turn)), floor, z + 0.12 * Math.abs(side) + Math.abs(side) * reach * Math.sin(Math.abs(turn)));
    stand.rotation.y = turn;
    group.add(stand);

    // The body: a soft slab on a narrower foot.
    const [base, rim] = [new Parts(), new Parts()];
    base.box(wide * 0.86, 0.56, 0.62, 0, 0.28, -0.08, { round: 0.03, segments: 2, shade: 0.5 });
    base.box(wide, 0.13, DEEP + 0.12, 0, 0.7, 0, { round: 0.05, segments: 4, tilt: TILT });
    rim.box(wide * 0.86 - 0.1, 0.012, 0.012, 0, 0.6, 0.29, { round: 0.004 });
    stand.add(base.mesh(coat([0.075, 0.075, 0.078], { gloss: 0.35 })), rim.mesh(coat([1, 0.93, 0.84], { glow: 1.3 })));

    const panel = new Group();
    panel.position.set(0, 0.7, 0);
    panel.rotation.x = TILT;
    stand.add(panel);
    const up = 0.0655;

    // What is printed on the panel itself.
    const print = sheet(Math.round(wide * 720), Math.round(DEEP * 720));
    const across = (value) => (value / wide + 0.5) * print.width;
    const down = (value) => (value / DEEP + 0.5) * print.height;
    prints.push({ name, print, across, down });
    const top = new Mesh(new PlaneGeometry(wide - 0.08, DEEP).rotateX(-Math.PI / 2), printed(shared, lamps, print.texture, [0.045, 0.045, 0.047]));
    top.position.y = up + 0.002;
    panel.add(top);

    for (const spec of KEYS[name]) {
      const holder = new Group();
      holder.position.set(spec.x, up, spec.y);
      panel.add(holder);
      const control = { ...spec, holder, sink: 0, speed: 0, down: false, lit: 0, goal: 0, wide, name_: name };
      const well = (w, h) => holder.add(new Mesh(shaded(new RoundedBoxGeometry(w, 0.02, h, 3, 0.009), 0.5), coat([0.012, 0.012, 0.013], { gloss: 0.7 })));
      if (spec.slides) {
        // A groove with a strip of light in it, and a cap that runs along.
        well(spec.w + 0.1, 0.075);
        control.strip = sheet(1024, 32);
        const strip = new Mesh(new PlaneGeometry(spec.w, 0.026).rotateX(-Math.PI / 2), printed(shared, lamps, control.strip.texture, [0.02, 0.02, 0.02]));
        strip.position.y = 0.0125; strip.material.uniforms.uLit.value = 2.2;
        control.cap = new Group();
        control.cap.add(new Mesh(shaded(new RoundedBoxGeometry(0.07, 0.07, 0.15, 4, 0.016)), coat([0.62, 0.61, 0.59], { gloss: 0.6 })), new Mesh(shaded(new RoundedBoxGeometry(0.008, 0.004, 0.12, 1, 0.001)), coat([0.02, 0.02, 0.02])));
        control.cap.children[0].position.y = 0.045; control.cap.children[1].position.y = 0.081;
        holder.add(strip, control.cap);
      } else {
        well(spec.w + 0.03, spec.h + 0.03);
        const cap = new Group();
        control.skin = coat([0.11, 0.11, 0.113], { gloss: 0.5 });
        const block = new Mesh(shaded(new RoundedBoxGeometry(spec.w, 0.07, spec.h, 4, 0.018), (x, y) => 0.55 + 0.45 * Math.min(1, (y + 0.035) / 0.05)), control.skin);
        control.face = sheet(Math.round(spec.w * 900), Math.round(spec.h * 900));
        control.plate = new Mesh(new PlaneGeometry(spec.w - 0.034, spec.h - 0.034).rotateX(-Math.PI / 2), printed(shared, lamps, control.face.texture, [0.11, 0.11, 0.113]));
        control.plate.position.y = 0.0354;
        cap.add(block, control.plate);
        cap.position.y = LIFT;
        holder.add(cap);
        control.cap = cap;
      }
      // Slightly larger than what you see: nobody aims to the millimetre.
      const hit = new Mesh(new RoundedBoxGeometry(spec.w + (spec.slides ? 0.12 : 0.03), 0.09, spec.slides ? 0.17 : spec.h + 0.03, 1, 0.01));
      hit.position.y = 0.045; hit.visible = false; hit.userData.control = control;
      holder.add(hit); hits.push(hit);
      controls.push(control);
    }
    if (name === "middle") {
      const glass = sheet(2048, Math.round((2048 * SCREEN.h) / SCREEN.w));
      const bezel = new Mesh(shaded(new RoundedBoxGeometry(SCREEN.w + 0.06, 0.03, SCREEN.h + 0.05, 3, 0.012)), coat([0.01, 0.01, 0.011], { gloss: 0.9 }));
      bezel.position.set(SCREEN.x, up, SCREEN.y);
      const view = new Mesh(new PlaneGeometry(SCREEN.w, SCREEN.h).rotateX(-Math.PI / 2), printed(shared, lamps, glass.texture, [0.006, 0.006, 0.007]));
      view.position.set(SCREEN.x, up + 0.0165, SCREEN.y); view.material.uniforms.uLit.value = 1.5;
      panel.add(bezel, view);
      group.userData.glass = glass;
    }
  }
  const { glass } = group.userData;

  const picture = (url) => {
    let image = waiting.get(url);
    if (!image) { image = new Image(); image.crossOrigin = "anonymous"; image.onload = () => { controls.forEach((control) => { if (control.face) control.face.key = ""; }); draw(); desk.onDraw?.(); }; image.src = url; waiting.set(url, image); }
    return image.complete && image.naturalWidth ? image : null;
  };
  const has = ({ id }) => {
    if (id.startsWith("reel:")) return Number(id.slice(5)) < (state.reels?.length || 0);
    if (["before", "next"].includes(id)) return !state.running && (state.reels?.length || 0) > 1;
    if (id === "halt") return (state.reels?.length || 0) > 0;
    if (["back", "ahead"].includes(id)) return Boolean(state.duration);
    if (["words", "gear"].includes(id)) return Boolean(state.running);
    if (id === "full") return state.full != null;
    if (id === "boom") return Boolean(state.mayBoom);
    if (id === "seek") return Boolean(state.duration);
    if (id === "volume") return state.volume != null;
    return true;
  };
  const isOn = ({ id }) => {
    if (id === "play") return true;
    if (id === "sound") return Boolean(state.audible);
    if (id === "words") return Boolean(state.captions);
    if (id === "lights") return state.lit > 30;
    if (id === "boom") return Boolean(state.boom);
    if (id === "full") return Boolean(state.full);
    if (id === "halt") return !state.running && !state.halted;
    if (id.startsWith("shape:")) return state.shape === id.slice(6);
    if (id.startsWith("reel:")) return state.reel === Number(id.slice(5));
    return false;
  };
  const ratioOf = (control) => (control.held != null ? control.held : control.id === "dim" ? (state.lit || 0) / 100 : control.id === "volume" ? (state.audible ? state.volume || 0 : 0) : state.duration ? Math.min(1, state.time / state.duration) : 0);

  function drawKey(control) {
    const { id, face, plate, skin } = control;
    const [on, there] = [isOn(control), has(control)];
    const reel = id.startsWith("reel:") ? state.reels?.[Number(id.slice(5))] : null;
    const shot = reel && picture(reel.picture);
    const key = JSON.stringify([on, there, state.playing, state.running, state.halted, state.held, state.full, state.audible, Boolean(shot), reel?.name, state.may]);
    if (face.key === key) return;
    face.key = key;
    const { ctx, width, height } = face;
    ctx.clearRect(0, 0, width, height);
    const [x, y] = [width / 2, height / 2];
    const white = on && !reel;
    if (white) { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, width, height); }
    const ink = white ? "#050505" : there ? "#fff" : "#3a3a3a";
    if (reel) {
      if (shot) { const scale = Math.max(width / shot.naturalWidth, height / shot.naturalHeight); ctx.globalAlpha = 1; ctx.drawImage(shot, (width - shot.naturalWidth * scale) / 2, (height - shot.naturalHeight * scale) / 2, shot.naturalWidth * scale, shot.naturalHeight * scale); }
      if (!on) { ctx.fillStyle = "rgba(0,0,0,.45)"; ctx.fillRect(0, 0, width, height); }
      if (on) { ctx.strokeStyle = "#fff"; ctx.lineWidth = 16; ctx.strokeRect(8, 8, width - 16, height - 16); }
    } else if (id === "play") {
      const label = state.running ? (state.playing ? "Pause" : "Play") : state.held ? "Back to film" : "Start the film";
      ctx.font = "600 78px sans-serif";
      const icon = height * 0.36;
      const size = state.running ? 88 : 66;
      word(ctx, label, x + icon * 0.62, y + 2, size, ink, { weight: 650, most: width * 0.72 });
      const half = ctx.measureText(label).width / 2;
      mark(ctx, state.running && state.playing ? "pause" : "play", x + icon * 0.62 - half - icon * 0.72, y, icon, ink);
    } else if (control.text) word(ctx, control.text, x, y + 2, height * 0.36, ink, { weight: 650 });
    else mark(ctx, { sound: state.audible ? "sound" : "mute", halt: state.running || state.halted ? "play" : "pause", lights: "lamp" }[id] || id, x, y, Math.min(height * 0.62, width * 0.6), ink, 1.8);
    face.texture.needsUpdate = true;
    control.goal = white ? 1 : 0;
    plate.material.uniforms.uTone.value.setScalar(there ? 0.11 : 0.035);
    skin.uniforms.uTone.value.setScalar(there ? 0.11 : 0.035);
  }
  function drawSlide(control) {
    const ratio = ratioOf(control);
    control.cap.position.x = (ratio - 0.5) * control.w;
    control.cap.visible = has(control);
    const key = `${Math.round(ratio * 1000)} ${has(control)}`;
    const { strip } = control;
    if (strip.key === key) return;
    strip.key = key;
    strip.ctx.clearRect(0, 0, strip.width, strip.height);
    strip.ctx.fillStyle = has(control) ? "#303030" : "#141414"; strip.ctx.fillRect(0, 0, strip.width, strip.height);
    strip.ctx.fillStyle = "#fff"; strip.ctx.fillRect(0, 0, strip.width * ratio, strip.height);
    strip.texture.needsUpdate = true;
  }
  function drawGlass() {
    const slide = controls.find((control) => control.held != null);
    const over = controls.find((control) => control.id === aimed);
    const reel = state.reels?.[state.reel];
    const headline = state.running ? state.title : reel ? reel.name || "Trailer" : state.title;
    const still = over?.id === "volume" && (state.keys ? `Film volume ${Math.round((state.volume || 0) * 100)}%. Click, then press ↑ or ↓` : state.volume == null && state.tap ? "Use the volume buttons on your device" : "");
    const status = state.wait || still || (!state.may ? state.why || "" : slide?.id === "seek" ? `Jump to ${formatRuntime(slide.held * state.duration)}` : slide?.id === "volume" ? `Volume ${Math.round(slide.held * 100)}%` : slide?.id === "dim" ? `Lights ${Math.round(slide.held * 100)}%`
      : over?.id.startsWith("reel:") ? state.reels?.[Number(over.id.slice(5))]?.name || "Trailer" : !state.audible && (state.running || reel) ? "Sound is off. Press M or the sound key" : state.running ? (state.playing ? "Film running" : "Film paused") : reel ? (state.halted ? "Trailer paused" : "Trailer running") : "Ready");
    const clock = state.duration ? `${formatRuntime(state.time)}  /  ${formatRuntime(state.duration)}` : "";
    const key = [headline, status, clock].join("|");
    if (glass.key === key) return;
    glass.key = key;
    const { ctx, width, height } = glass;
    ctx.clearRect(0, 0, width, height);
    slab(ctx, 0, 0, width, height, 0, "#020202");
    word(ctx, headline || "", 46, height * 0.35, 74, "#fff", { align: "left", weight: 650, most: 1240 });
    word(ctx, status, 46, height * 0.73, 46, "#9a9a9a", { align: "left", weight: 500, most: 1240 });
    word(ctx, clock, width - 46, height * 0.5, 84, "#fff", { align: "right", weight: 550 });
    glass.texture.needsUpdate = true;
  }
  function drawPanels() {
    for (const { name, print, across, down } of prints) {
      const key = JSON.stringify([state.running, state.reels?.length, state.mayBoom, state.full != null, Boolean(state.duration)]);
      if (print.key === key) continue;
      print.key = key;
      const { ctx } = print;
      ctx.clearRect(0, 0, print.width, print.height);
      for (const [text, x, y] of HEADS[name]) word(ctx, text, across(x), down(y), 23, "#8d8d8d", { align: "left", weight: 650 });
      for (const spec of KEYS[name]) {
        if (!spec.name || spec.slides || (spec.id === "full" && state.full == null) || (spec.id === "boom" && !state.mayBoom)) continue;
        const color = has(spec) ? "#c4c4c4" : "#3c3c3c";
        word(ctx, spec.key ? `${spec.name}   ${spec.key}` : spec.name, across(spec.x), down(spec.y + spec.h / 2 + 0.038), 23, color, { weight: 550 });
      }
      print.texture.needsUpdate = true;
    }
  }
  function draw() {
    controls.forEach((control) => {
      const reel = control.id.startsWith("reel:");
      control.holder.visible = (reel ? Number(control.id.slice(5)) < (state.reels?.length || 0) : (control.id !== "boom" || Boolean(state.mayBoom)) && (control.id !== "full" || state.full != null));
      if (control.slides) drawSlide(control); else if (control.holder.visible) drawKey(control);
    });
    drawGlass(); drawPanels();
  }

  const at = new Vector3();
  const desk = {
    group,
    dispose() { [glass, ...prints.map(({ print }) => print), ...controls.map((control) => control.face || control.strip)].forEach(({ texture }) => texture.dispose()); },
    show(next) { state = next; draw(); },
    // The key under a ray, how far away it is, and where along a slider.
    pick(raycaster, reach = REACH) {
      group.updateMatrixWorld();
      const [hit] = raycaster.intersectObjects(hits, false).filter(({ object }) => object.userData.control.holder.visible);
      if (!hit) return null;
      return { id: hit.object.userData.control.id, far: hit.distance > reach, works: has(hit.object.userData.control), at: this.along(hit.object.userData.control.id, raycaster) ?? 0 };
    },
    // Where a ray meets a slider's panel, from 0 to 1, also when it left the groove.
    along(id, raycaster) {
      const control = controls.find((one) => one.id === id);
      if (!control?.slides) return null;
      const { origin, direction } = raycaster.ray;
      const from = control.holder.worldToLocal(at.copy(origin)).clone();
      const to = control.holder.worldToLocal(at.copy(origin).add(direction)).sub(from);
      if (to.y > -0.001) return null;
      return Math.max(0, Math.min(1, (from.x - (to.x * from.y) / to.y) / control.w + 0.5));
    },
    ends(id) { const control = controls.find((one) => one.id === id); return control ? [-0.5, 0.5].map((side) => control.holder.localToWorld(new Vector3(side * control.w, 0.04, 0))) : null; },
    aim(id) { if (id === aimed) return; aimed = id; drawGlass(); },
    press(id) { const control = controls.find((one) => one.id === id); if (control) { control.down = true; window.setTimeout(() => { control.down = false; desk.onDraw?.(); }, 130); } },
    hold(id, value) { const control = controls.find((one) => one.id === id); if (!control) return; control.held = value; drawSlide(control); drawGlass(); },
    spot(id) { const control = controls.find((one) => one.id === id); return control ? control.holder.getWorldPosition(new Vector3()) : null; },
    // Keys sink and come back with a spring, and their light follows.
    step(delta) {
      let moving = false;
      for (const control of controls) {
        const lit = control.id === aimed ? 1 : 0;
        const glow = control.lit + (lit - control.lit) * (1 - Math.exp(-delta * 22));
        if (Math.abs(glow - control.lit) > 0.002) { control.lit = glow; moving = true; }
        if (control.slides) { control.cap.scale.setScalar(1 + 0.14 * control.lit); continue; }
        const goal = control.down ? 1 : 0;
        control.speed += ((goal - control.sink) * 1500 - control.speed * 46) * Math.min(delta, 0.02);
        control.sink += control.speed * Math.min(delta, 0.02);
        if (Math.abs(goal - control.sink) > 0.002 || Math.abs(control.speed) > 0.02) moving = true; else { control.sink = goal; control.speed = 0; }
        control.cap.position.y = LIFT - control.sink * TRAVEL + control.lit * 0.006;
        const works = has(control);
        control.plate.material.uniforms.uLit.value = control.goal ? 0.85 + control.lit * 0.5 : works ? 0.62 + control.lit * 0.8 : 0.4;
        control.skin.uniforms.uShine.value = works ? control.goal * 4.2 + control.lit * 1.1 : 0;
      }
      return moving;
    },
  };
  return desk;
}

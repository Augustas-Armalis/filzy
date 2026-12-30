import { AddEquation, CanvasTexture, CustomBlending, LinearFilter, LinearMipmapLinearFilter, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial, Vector3 } from "three";
import { formatRuntime } from "@/lib/movie";
import { mark, slab, word } from "@/pages/movie/theatre/marks";
import { CUTS } from "@/pages/movie/theatre/shapes";

/*
  The player's controls on the cinema screen itself, for when you fly and have no
  cursor: look at the screen and they come up at its foot, the dot in the middle is the
  pointer. They keep about the same size in your eyes wherever you are, and go away
  when you look elsewhere or keep still. The same buttons as the player's own bar.
*/
const WIDTH = 1640;
const PAD = 26;
const HEIGHT = 330;

export function createSheet(anisotropy = 8) {
  const canvas = Object.assign(document.createElement("canvas"), { width: WIDTH, height: HEIGHT });
  const ctx = canvas.getContext("2d");
  const texture = new CanvasTexture(canvas);
  texture.minFilter = LinearMipmapLinearFilter; texture.magFilter = LinearFilter; texture.generateMipmaps = true; texture.anisotropy = anisotropy;
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform sampler2D uMap; uniform float uShown; uniform float uPart; varying vec2 vUv; void main() { vec4 ink = texture2D(uMap, vec2(vUv.x, 1.0 - (1.0 - vUv.y) * uPart)); gl_FragColor = vec4(ink.rgb * ink.a, ink.a) * uShown; }",
    uniforms: { uMap: { value: texture }, uShown: { value: 0 }, uPart: { value: 1 } },
  });
  const mesh = new Mesh(new PlaneGeometry(1, 1).translate(0, 0.5, 0), material);
  mesh.renderOrder = 9; mesh.visible = false; mesh.position.z = 0.06; mesh.frustumCulled = false;

  let state = {};
  let aimed = "";
  let overAt = 0;
  let down = "";
  let held = null;
  let shown = 0;
  let wanted = false;
  let key = "";
  let boxes = [];
  const height = HEIGHT;

  function plan() {
    const list = [];
    const put = (id, x, y, w, h, more) => list.push({ id, x, y, w, h, ...more });
    if (!state.running && state.may && state.duration) put("seek", 60, 62, WIDTH - 120, 56, { slides: true });
    if (state.running) {
      if (state.may) put("seek", 60, 62, WIDTH - 120, 56, { slides: true });
      let x = 60;
      const y = 150;
      if (state.may) { put("play", x, y, 132, 120, { icon: state.playing ? "pause" : "play", big: true }); put("back", x + 144, y, 112, 120, { icon: "back" }); put("ahead", x + 260, y, 112, 120, { icon: "ahead" }); x += 384; }
      put("sound", x, y, 112, 120, { icon: state.audible ? "sound" : "mute", dim: !state.audible });
      if (state.volume != null) put("volume", x + 118, y, 130, 120, { slides: true });
      let end = WIDTH - 60;
      const right = (id, w, more) => { end -= w; put(id, end, y, w - 4, 120, more); };
      right("gear", 112, { icon: "gear" });
      if (state.may) { right("booth", 112, { icon: "booth" }); right("lights", 112, { icon: "lamp", dim: state.lit <= 30 }); }
      right("words", 112, { icon: "words", dim: !state.captions });
      if (state.may) for (const { id, label } of [...CUTS].reverse()) right(`shape:${id}`, 104, { text: label.replace(":1", ""), chosen: state.shape === id });
    } else {
      const y = 158;
      let x = 60;
      if (state.may) { put("play", x, y, 440, 112, { icon: "play", text: state.held ? "Back to the film" : "Start the film", solid: true }); x += 464; }
      const reels = state.reels?.length || 0;
      if (state.may && reels > 1) { put("before", x, y, 112, 112, { icon: "before" }); x += 116; }
      if (state.may && reels) { put("halt", x, y, 112, 112, { icon: state.halted ? "play" : "pause" }); x += 116; }
      if (state.may && reels > 1) { put("next", x, y, 112, 112, { icon: "next" }); x += 116; }
      if (reels) { put("sound", x, y, 112, 112, { icon: state.audible ? "sound" : "mute", dim: !state.audible }); put("volume", x + 122, y, 230, 112, { slides: true }); }
      if (state.may) { put("booth", WIDTH - 172, y, 112, 112, { icon: "booth" }); put("lights", WIDTH - 288, y, 112, 112, { icon: "lamp", dim: state.lit <= 30 }); if (state.full != null) put("full", WIDTH - 404, y, 112, 112, { icon: "full" }); }
    }
    return list;
  }
  const NAMES = { play: () => (state.running ? (state.playing ? "Pause" : "Play") : "Start the film"), full: () => (state.full ? "Leave full screen" : "Full screen"), back: () => "Back 10 seconds", ahead: () => "Forward 10 seconds", sound: () => (state.audible ? "Mute" : "Sound on"), words: () => (state.captions ? "Subtitles off" : "Subtitles on"), lights: () => (state.lit > 30 ? "Lights down" : "Lights up"), gear: () => "Quality, servers, subtitles", booth: () => "Projection booth", before: () => "Trailer before", halt: () => (state.halted ? "Play the trailer" : "Pause the trailer"), next: () => "Next trailer" };
  function draw() {
    boxes = plan();
    const seeking = held?.id === "seek" ? held.at : null;
    const ratio = seeking != null ? seeking : state.duration ? Math.min(1, state.time / state.duration) : 0;
    const loud = held?.id === "volume" ? held.at : state.audible ? state.volume || 0 : 0;
    const now = JSON.stringify([boxes, aimed, overAt, down, Math.round(ratio * 1600), Math.round(loud * 100), held?.id, Math.floor(state.time || 0), state.duration, state.title, state.reel, state.reels?.[state.reel]?.name, state.why, state.wait]);
    if (now === key) return;
    key = now;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    slab(ctx, 0, 0, WIDTH, height, 54, "rgba(6,6,6,.86)");
    const over = boxes.find(({ id }) => id === aimed);
    const label = held ? (seeking != null ? formatRuntime(seeking * state.duration) : `Volume ${Math.round(loud * 100)}%`) : over ? (over.id.startsWith("shape:") ? (over.id === "shape:original" ? "The film's own shape" : `Screen ${over.text}`) : over.id === "volume" ? `Volume ${Math.round(loud * 100)}%` : over.slides ? `Jump to ${formatRuntime(overAt * state.duration)}` : over.id === "play" && !state.running ? "" : NAMES[over.id]?.()) : state.wait || "";
    if (state.running || state.duration) {
      const [x, w] = [60, WIDTH - 120];
      slab(ctx, x, 86, w, 8, 4, "rgba(255,255,255,.28)");
      slab(ctx, x, 86, Math.max(8, w * ratio), 8, 4, "#fff");
      if (state.may) { ctx.beginPath(); ctx.arc(x + w * ratio, 90, aimed === "seek" || seeking != null ? 21 : 14, 0, 7); ctx.fillStyle = "#fff"; ctx.fill(); }
      word(ctx, `${formatRuntime(seeking != null ? seeking * state.duration : state.time || 0)} / ${formatRuntime(state.duration || 0)}`, x, 46, 34, "#fff", { align: "left", weight: 600 });
      word(ctx, label || (state.running ? state.title : state.reels?.[state.reel]?.name || state.title) || "", WIDTH - 60, 46, 34, label ? "#fff" : "rgba(255,255,255,.62)", { align: "right", weight: 550, most: 900 });
    } else {
      word(ctx, label || (state.may ? state.reels?.[state.reel]?.name || state.title : state.why) || "", 64, 62, 38, label ? "#fff" : "rgba(255,255,255,.72)", { align: "left", weight: 600, most: WIDTH - 130 });
    }
    for (const { id, x, y, w, h, icon, text, dim, chosen, solid, slides, big } of boxes) {
      if (id === "volume") {
        const [my, knob] = [y + h / 2, x + w * loud];
        slab(ctx, x, my - 4, w, 8, 4, "rgba(255,255,255,.28)");
        if (loud > 0.02) slab(ctx, x, my - 4, w * loud, 8, 4, "#fff");
        ctx.beginPath(); ctx.arc(knob, my, id === aimed || held?.id === id ? 21 : 14, 0, 7); ctx.fillStyle = "#fff"; ctx.fill();
      }
      if (slides) continue;
      const hot = id === aimed;
      if (solid) slab(ctx, x, y, w, h, 28, down === id ? "#cfcfcf" : hot ? "#fff" : "#ececec");
      else if (chosen) slab(ctx, x + 4, y + 22, w - 8, h - 44, 24, "#fff");
      else if (hot) slab(ctx, x + 2, y + 2, w - 4, h - 4, 28, down === id ? "rgba(255,255,255,.4)" : "rgba(255,255,255,.2)");
      const ink = solid || chosen ? "#000" : dim && !hot ? "rgba(255,255,255,.55)" : "#fff";
      const [mx, my] = [x + w / 2, y + h / 2];
      if (icon && text) { mark(ctx, icon, x + 74, my, 50, ink); word(ctx, text, x + 116, my + 2, 40, ink, { align: "left", weight: 650 }); }
      else if (icon) mark(ctx, icon, mx, my, big ? 74 : 58, ink);
      else word(ctx, text, mx, my + 1, 31, ink, { weight: 650 });
    }
    texture.needsUpdate = true;
  }

  const spot = new Vector3();
  return {
    mesh,
    get shown() { return shown > 0.4; },
    show(next) { state = next; draw(); },
    // On the screen's foot, about half of your view wide, and never wider than the screen.
    place(camera, { width: wide, bottom }, narrow) {
      const far = Math.max(2, spot.set(0, bottom, 0).distanceTo(camera.position));
      const view = 2 * far * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect;
      const size = Math.min(wide * 0.94, view * (narrow ? 0.86 : 0.5));
      const tall = (size * height) / WIDTH;
      mesh.scale.set(size, tall, 1);
      const slack = narrow ? (wide * 0.97 - size) / 2 : 0;
      mesh.position.x = Math.max(-slack, Math.min(slack, camera.position.x)); mesh.position.y = bottom + Math.min(size * 0.035, 0.7);
      material.uniforms.uPart.value = height / canvas.height;
      mesh.userData.size = [size, tall];
    },
    // What lies under a point of the screen's wall, in metres.
    pick({ x, y }) {
      if (shown < 0.4 || !mesh.userData.size) return null;
      const [size, tall] = mesh.userData.size;
      const px = ((x - mesh.position.x) / size + 0.5) * WIDTH;
      const py = (1 - (y - mesh.position.y) / tall) * height;
      if (px < -PAD || px > WIDTH + PAD || py < -PAD || py > height + PAD) return null;
      const box = boxes.find((one) => px >= one.x - 2 && px <= one.x + one.w + 2 && py >= one.y - (one.slides ? 14 : 6) && py <= one.y + one.h + 6);
      return { id: box?.id || "sheet", works: true, at: box?.slides ? this.along(box.id, { x }) : 0 };
    },
    along(id, { x }) {
      const box = boxes.find((one) => one.id === id);
      const [size] = mesh.userData.size;
      return box ? Math.max(0, Math.min(1, (((x - mesh.position.x) / size + 0.5) * WIDTH - box.x) / box.w)) : null;
    },
    // Both ends of a slider in the hall.
    ends(id) {
      const box = boxes.find((one) => one.id === id);
      if (!box) return null;
      const [size, tall] = mesh.userData.size;
      return [box.x, box.x + box.w].map((x) => new Vector3(mesh.position.x + (x / WIDTH - 0.5) * size, mesh.position.y + (1 - (box.y + box.h / 2) / height) * tall, mesh.position.z));
    },
    aim(id, at = 0) { const slides = id === "seek"; if (id === aimed && (!slides || Math.abs(at - overAt) < 0.0005)) return; aimed = id; overAt = slides ? at : 0; draw(); },
    press(id) { down = id; draw(); window.setTimeout(() => { down = ""; draw(); this.onDraw?.(); }, 140); },
    hold(id, at) { held = at == null ? null : { id, at }; draw(); },
    want(on) { wanted = on; },
    step(delta, calm) {
      const goal = wanted ? 1 : 0;
      if (shown === goal) return false;
      shown = calm ? goal : shown + (goal - shown) * (1 - Math.exp(-delta * (wanted ? 14 : 8)));
      if (Math.abs(goal - shown) < 0.01) shown = goal;
      material.uniforms.uShown.value = shown; mesh.visible = shown > 0;
      return true;
    },
    dispose() { texture.dispose(); material.dispose(); mesh.geometry.dispose(); },
  };
}

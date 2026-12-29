import { Group, Mesh, MeshBasicMaterial, PlaneGeometry, Scene, Vector3 } from "three";
import { pieces, screen, threshold, tunnel } from "@/pages/movie/theatre/stadium/arena";
import { crowd } from "@/pages/movie/theatre/stadium/crowd";
import { Dancer } from "@/pages/movie/theatre/stadium/dancer";
import { BOWL, DANCER, GRAND, PASSAGE, struck } from "@/pages/movie/theatre/stadium/doors";
import { createGlow } from "@/pages/movie/theatre/stadium/glow";
import { lights, spill } from "@/pages/movie/theatre/stadium/lights";
import { createSound } from "@/pages/movie/theatre/stadium/sound";
import { Song } from "@/pages/movie/theatre/stadium/video";

/*
  Behind the door. It has a scene of its own, in the door's own directions, so it
  is the same place whichever door you took. This file and everything it needs is
  one download that nobody gets who never comes near a door.

  The evening has acts. Until you stand at the curtain everything behind it is dark
  and waits. Then, in seconds from that moment:
*/
export const CUES = { lamp: 1.1, open: 1.9, opening: 2.7, star: 3.1, song: 4.7 };
// The star starts to move on the third beat of the song, and on the ninth everything goes on.
const DANCE = 2;
const BANG = 8;
const TEMPO = 113.33 / 60;
// Three colours at a time. Every sixteen beats the next three.
const PALETTES = [
  [[1, 0.08, 0.42], [0.08, 0.42, 1], [1, 0.55, 0.08]],
  [[0.5, 0.1, 1], [0.05, 0.85, 0.75], [1, 0.12, 0.4]],
  [[1, 0.35, 0.05], [0.85, 0.05, 0.75], [1, 0.8, 0.15]],
  [[0.05, 0.6, 1], [0.15, 0.95, 0.35], [0.75, 0.15, 1]],
];
// A layer of its own, for the one thing that is being handed over.
const ALONE = 5;
const between = (low, high, value) => Math.max(low, Math.min(high, value));
const smooth = (value) => { const v = between(0, 1, value); return v * v * (3 - 2 * v); };
// So much of every picture's time may go into building, in milliseconds.
const SLICE = 3;

export class Show {
  constructor({ shared, light, calm, host, cover, onSound, air }) {
    this.light = light;
    this.calm = calm;
    this.glow = createGlow(shared, { light, calm });
    this.scene = new Scene();
    this.video = new Song(host, { cover, onSound });
    this.lead = 0;
    this.video.from = () => (this.lead ? (performance.now() - this.lead) / 1000 : 0);
    this.air = air;
    this.behind = [];
    this.clock = 0;
    this.beat = 0;
    this.melt = 0;
    this.ready = false;
    const { mesh, uSwing } = spill(this.glow);
    this.spill = mesh;
    this.uSwing = uSwing;
    this.color = new Vector3();
    this.reset();
  }

  /*
    Two jobs, both done in thin slices between two pictures. Near a door only the
    way in is made, which is next to nothing. The arena is made while you walk
    through the passage, and the curtain waits for it.
  */
  prepare(run, view) { return this.hand(this.makeWay(run, view)); }
  furnish(run, view) { return this.whole ||= this.hand(this.makeArena(run, view)); }
  hand(job) { return new Promise((resolve, reject) => { this.job = { job, resolve, reject }; }); }
  // Called before every picture. True while there is something left to do.
  work() {
    if (!this.job) return false;
    const { job, resolve, reject } = this.job;
    const end = performance.now() + SLICE;
    try {
      let step;
      do { step = job.next(); } while (!step.done && step.value !== "rest" && performance.now() < end);
      if (step.done || this.gone) { this.job = null; resolve(); }
    } catch (error) { this.job = null; reject(error); }
    return true;
  }
  *makeWay(run, view) {
    const { glow, scene } = this;
    const { way, mouth, own } = tunnel(glow);
    this.own = own; this.mouth = mouth;
    scene.add(way);
    // Keeps what is already drawn behind an open door, see doorway.js.
    this.gap = new Mesh(new PlaneGeometry(1, 1).rotateY(Math.PI), new MeshBasicMaterial({ colorWrite: false }));
    this.gap.renderOrder = -10;
    scene.add(this.gap);
    this.fit({ width: 1.7, height: 2.3 });
    this.move(0.016);
    yield "rest";
    yield* this.warm(run, view, [way, this.gap, ...this.sill, this.spill]);
  }
  *makeArena(run, view) {
    const { glow, light, calm, scene } = this;
    const group = new Group();
    const mine = [group];
    group.add(this.mouth);
    for (const piece of pieces(glow, light)) { group.add(piece()); yield "rest"; }
    const big = screen(glow);
    group.add(big);
    const people = yield* crowd(glow, { light });
    this.people = people.count;
    mine.push(people.group);
    yield "rest";
    const dancer = new Dancer(glow, { light, calm });
    mine.push(dancer.group);
    yield "rest";
    mine.push(lights(glow, { light }));
    yield "rest";
    yield* this.warm(run, view, mine);
    // Everything the curtain hides.
    for (const part of mine) { part.visible = false; scene.add(part); }
    this.dancer = dancer; this.screen = big; this.behind = mine;
    this.built = true;
  }
  // To the graphics card, one thing at a time on a single point of the picture, so that the first real look at it costs nothing.
  *warm({ renderer }, view, groups) {
    const parts = [];
    for (const group of groups) group.traverse((node) => { if (node.isMesh || node.isPoints) parts.push(node); });
    const { scene } = this;
    let left = parts.length;
    const eye = view.clone();
    for (const part of parts) { renderer.compileAsync(part, eye, scene).catch(() => {}).then(() => { left -= 1; }); yield "rest"; }
    // The card's own program does this beside us, there is nothing to do but wait.
    for (let i = 0; left > 0 && i < 600; i += 1) yield "rest";
    const alone = new Scene();
    for (const part of parts) {
      const { parent, frustumCulled, visible } = part;
      part.frustumCulled = false; part.visible = true;
      alone.add(part);
      renderer.setScissorTest(true);
      renderer.setScissor(0, 0, 1, 1);
      renderer.render(alone, eye);
      renderer.setScissorTest(false);
      alone.remove(part);
      parent?.add(part);
      part.frustumCulled = frustumCulled; part.visible = visible;
      yield "rest";
    }
  }

  // The door you came through decides how wide the way back is.
  fit(door) {
    if (this.size === door.width) return;
    this.size = door.width;
    this.sill?.forEach((mesh) => { this.scene.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); });
    const { wall, leaf } = threshold(this.glow, door);
    this.sill = [wall, leaf];
    this.leaf = leaf;
    this.gap.scale.set(door.width / GRAND, door.height / GRAND, 1);
    this.gap.position.set(0, door.height / 2 / GRAND, -0.046 / GRAND);
    this.scene.add(wall, leaf);
  }

  start() { if (this.on) return; this.on = true; this.sound ||= createSound(this.air?.()); }
  stop() { this.on = false; this.lead = 0; this.video.pause(); this.video.hide(); this.sound?.stop(); this.reset(); }

  // Back to the dark, for whoever comes next.
  reset() {
    this.since = -1;
    this.sung = 0;
    this.bang = -1;
    this.done = {};
    this.lamps = 0;
    this.waited = 0;
    this.go = 0;
    this.melt = 0;
    this.been = false;
    this.shut = 0;
    const { uStage, uParty, uWave, uFlash, uPhones, uSky } = this.glow;
    for (const slot of [uStage, uParty, uWave, uFlash, uPhones]) slot.value = 0;
    uSky.value.set(0, 0);
    if (!this.own) return;
    this.own.uOpen.value = 0; this.own.uSpot.value = 0; this.own.uDark.value = 1;
    if (this.screen) this.screen.material.uniforms.uOn.value = 0;
  }
  // Somebody is on the way. The curtain is open before they are there.
  knock() { if (this.since < 0 && this.built) { this.since = 1; this.sound?.hush(); } }
  // With reduced motion there are no acts, it is simply on.
  skip() { this.since = 60; if (this.own) this.own.uOpen.value = 1; this.done = { lamp: true, open: true, star: true, roll: true }; this.video.cue(); this.sung = 60; this.bang = 60; this.first = this.beat; }
  /* One song for everybody in the showing: whoever heard it first sets the time. */

  // Seconds since it began, or nothing before that.
  get heard() { return this.on && this.video.cued && this.sung > 0 ? this.sung : null; }
  // A friend is this far into it.
  follow(seconds) {
    const mine = this.heard;
    this.lead = performance.now() - seconds * 1000;
    if (mine == null || seconds - mine < 0.6) return;
    this.sung = seconds;
    this.video.jump();
  }
  get opened() { return this.own ? this.own.uOpen.value : 0; }
  once(name, act) { if (this.done[name]) return; this.done[name] = true; act?.(); }

  // Which light is on, and what happens next.
  acts(delta, deep) {
    const { glow, own, calm, sound, video } = this;
    own.uDeep.value = deep;
    const lamps = Math.floor((deep + 8) / 5);
    if (this.since < 0) { if (lamps > this.lamps && lamps < 9) sound?.buzz(); this.lamps = lamps; own.uLeak.value = 0.4 + 0.25 * Math.sin(this.clock * 1.7); return; }
    this.since += delta;
    const { since } = this;
    // Behind whoever leaves it closes again, so the hall never sees any of this.
    if (this.outside) this.been = true;
    const leaving = this.been && deep < PASSAGE - 13;
    if (leaving && !this.shut) sound?.curtain(1.2);
    this.shut = between(0, 1, this.shut + (leaving ? delta : -delta) / 1.1);
    own.uDark.value = Math.max(0, own.uDark.value - delta * 5);
    if (since > CUES.lamp) this.once("lamp", () => sound?.clunk());
    own.uSpot.value = this.done.lamp ? Math.min(1, own.uSpot.value + delta * 14) * (1 - 0.8 * glow.uParty.value) : 0;
    own.uLeak.value = 0.65 * (1 - glow.uParty.value);
    if (since > CUES.open) { this.once("open", () => sound?.curtain(CUES.opening)); own.uOpen.value = smooth((since - CUES.open) / CUES.opening) * (1 - smooth(this.shut)); }
    glow.uPhones.value = smooth((since - CUES.open) / 2.6);
    if (since > CUES.star) this.once("star", () => sound?.clunk());
    glow.uStage.value = this.done.star ? Math.min(1, glow.uStage.value + delta * 9) : 0;
    // Your friends are in the middle of it, so you do not wait for the start.
    if (!video.cued && this.lead && since > CUES.open + 0.6 && video.live) { video.cue(); this.sung = video.from(); }
    // The song may need a moment more than the curtain does. Then everybody waits, but not for ever.
    if (since > CUES.song && !video.cued) { this.waited += delta; if (video.live || this.waited > 2) video.cue(); }
    if (!video.cued) return;
    const heard = video.now();
    if (heard == null) this.sung += this.sung > 0 || !video.live || since > CUES.song + 3.5 ? delta : 0;
    else this.sung = heard > this.sung - 0.3 ? Math.max(this.sung, heard, 0.001) : this.sung + delta;
    const beats = this.sung * TEMPO;
    this.screen.material.uniforms.uOn.value = calm ? 1 : Math.min(1, this.sung / 0.55);
    this.go = smooth((beats - DANCE) / 1.5);
    if (beats > BANG - 3) this.once("roll", () => sound?.roll((BANG - beats) / TEMPO));
    if (beats > BANG && this.bang < 0) { this.bang = 0; this.first = Math.floor(this.beat); sound?.boom(); }
    if (this.bang < 0) return;
    this.bang += delta;
    glow.uParty.value = Math.min(1, this.bang / 0.12);
    glow.uWave.value = 20 + this.bang * 330;
    glow.uFlash.value = calm ? 0 : Math.min(1, this.bang / 0.1) * Math.exp(-this.bang * 1.7);
    // Fireworks at the bang, and again every sixty-four beats.
    const turn = (this.beat - this.first) % 64;
    glow.uSky.value.set(this.bang, calm ? 0 : between(0, 1, Math.min(turn * 2, (22 - turn) * 0.3)));
  }

  move(delta) {
    const { glow, calm } = this;
    this.clock += delta * (calm ? 0.35 : 1);
    glow.uTime.value = this.clock;
    // The lights keep the song's own time. When it is not there they keep their own.
    const heard = this.video.now();
    const free = this.beat + delta * TEMPO;
    if (heard == null) this.beat = free;
    else {
      const off = heard * TEMPO - (this.beat % 1000000) - (this.shift || 0);
      // Whole beats never jump, only the part between two of them is pulled in line.
      this.shift = (this.shift || 0) + Math.round(off);
      this.beat = free + (off - Math.round(off)) * Math.min(1, delta * 3);
    }
    const { beat } = this;
    glow.uBeat.value = beat;
    glow.uPulse.value = calm ? 0 : Math.exp(-(beat - Math.floor(beat)) * 4.2);
    // Fire and confetti now and then, the lasers half of the time.
    const live = this.bang >= 0 ? 1 : 0;
    const bar = (((beat - (this.first || 0)) % 64) + 64) % 64;
    const swell = (from, to) => Math.max(0, Math.min(1, (bar - from) * 1.2, (to - bar) * 0.8));
    glow.uFire.value = calm ? 0 : live * Math.max(swell(15.5, 18), swell(31.5, 33.5), swell(47.5, 50), Math.max(0, Math.min(1, (5 - bar) * 0.8))) * (0.75 + 0.25 * glow.uPulse.value);
    glow.uConfetti.value = calm ? 0 : live * Math.max(bar < 1 ? 1 : swell(0, 24), swell(32, 46)) * 0.9;
    glow.uLaser.value = live * (calm ? 0.25 : Math.max(swell(8, 31), swell(40, 63)));
    // Colours melt from one set to the next.
    const turn = Math.floor(beat / 16);
    const mix = Math.min(1, (beat / 16 - turn) * 8);
    const [now, before] = [PALETTES[turn % 4], PALETTES[(turn + 3) % 4]];
    glow.uColors.value.forEach((slot, index) => slot.set(...now[index].map((value, channel) => before[index][channel] + (value - before[index][channel]) * mix)));
    const [a, b] = glow.uColors.value;
    glow.uScreenGlow.value.copy(a).lerp(b, 0.5 + 0.5 * Math.sin(beat * 0.3)).multiplyScalar(0.75).addScalar(0.3).multiplyScalar((0.95 + 0.15 * glow.uPulse.value) * (live || 0.3 * (this.screen?.material.uniforms.uOn.value || 0)));
    if (!this.dancer) return;
    const go = beat * (calm ? 0.1 : 0.4);
    glow.uPool.value.forEach((slot, index) => slot.set(Math.sin(go * (0.5 + index * 0.07) + index * 2.1) * 40, BOWL.z + 4 + Math.cos(go * (0.4 + index * 0.05) + index * 1.3) * 52, 12 + index, 1 + 0.35 * glow.uPulse.value * (index % 2 === Math.floor(beat) % 2 ? 1 : 0)));
    this.dancer.step(beat, this.clock, delta, this.bang > 1 ? 1 : this.go || 0, live);
    glow.uHit.value.z += delta;
  }

  step(delta, at, { swing, away }) {
    this.outside = away && at.z < -PASSAGE + 2;
    this.acts(delta, away ? -at.z : 0);
    this.move(delta);
    this.uSwing.value = swing;
    // The song's player is a page of its own, so it too waits until you are well inside.
    if (away && this.on && (at.z < -7 || this.calm)) this.video.play();
    // The picture comes with the bang. Until then the player still shows its buttons.
    this.melt = this.video.clean && this.bang > 0.12 ? Math.min(1, this.melt + delta / 0.35) : 0;
    if (this.screen) this.screen.material.uniforms.uLive.value = smooth(this.melt);
    const deep = between(0, 1, -at.z / PASSAGE);
    const near = Math.max(0, 1 - Math.hypot(at.x, Math.max(0, at.z)) / 9);
    if (this.since < 0) this.sound?.walk(deep, away ? 1 : swing * near);
    else if (this.bang > 3) this.sound?.out(deep);
    // Behind the door it is only a thump, in the open it is a stadium.
    this.video.hear(away ? 0.25 + 0.75 * deep * deep : 0.25 * swing * near);
  }

  // Something thrown, in the stadium's steps. True if it hit somebody or something on stage.
  meet(at) {
    const what = struck(at);
    if (what) { this.dancer.hit(what); if (what === "dancer") this.sound?.ouch(); else this.sound?.quack(); }
    return what;
  }
  landed({ x, z }) { this.glow.uHit.value.set(x, z, 0, 1); if (Math.hypot(x - DANCER.x, z - DANCER.z) > 10) this.sound?.cheer(0.16, 0.9); }
  mute() { this.video.toggle(); this.sound?.mute(!this.video.sound && !this.video.asking && !this.video.refused); }

  // "through": seen from the hall. "gap": the door stands open behind you.
  look({ gap, through }) {
    this.hidden = through || !this.opened;
    this.gap.visible = gap;
    // Shut, there is nothing to see behind it, so nothing is drawn.
    const seen = !through && (this.opened > 0 || this.outside);
    for (const part of this.behind) part.visible = seen;
    this.leaf.visible = !gap && !through;
  }
  // The player lies under the picture and shows wherever that has a hole, so it is only there when it may be seen.
  place(view, size, box) { this.video.place(view, size, this.hidden || !this.melt ? null : box); }

  dispose() {
    this.gone = true;
    this.job?.resolve(); this.job = null;
    this.sound?.stop();
    this.video.dispose();
    const free = (node) => {
      node.geometry?.dispose();
      if (!node.material) return;
      for (const { value } of Object.values(node.material.uniforms || {})) if (value?.isTexture) value.dispose();
      node.material.dispose();
      node.dispose?.();
    };
    this.scene.traverse(free);
    free(this.spill);
    this.scene.clear();
  }
}

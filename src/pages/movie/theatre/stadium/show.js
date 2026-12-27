import { Mesh, MeshBasicMaterial, PlaneGeometry, Scene, Vector3 } from "three";
import { arena, threshold } from "@/pages/movie/theatre/stadium/arena";
import { crowd } from "@/pages/movie/theatre/stadium/crowd";
import { Dancer } from "@/pages/movie/theatre/stadium/dancer";
import { PASSAGE } from "@/pages/movie/theatre/stadium/doors";
import { createGlow } from "@/pages/movie/theatre/stadium/glow";
import { lights, spill } from "@/pages/movie/theatre/stadium/lights";
import { Song } from "@/pages/movie/theatre/stadium/video";

/*
  Behind the door. It has a scene of its own, in the door's own directions, so it
  is the same place whichever door you took. This file and everything it needs is
  one download that nobody gets who never comes near a door.
*/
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
const breath = () => new Promise((resolve) => { window.setTimeout(resolve, 12); });

export class Show {
  constructor({ shared, light, calm, host, cover, onSound }) {
    this.light = light;
    this.calm = calm;
    this.glow = createGlow(shared, { light, calm });
    this.scene = new Scene();
    this.video = new Song(host, { cover, onSound });
    this.clock = 0;
    this.beat = 0;
    this.melt = 0;
    this.ready = false;
    const { mesh, uSwing } = spill(this.glow);
    this.spill = mesh;
    this.uSwing = uSwing;
    this.color = new Vector3();
  }

  // Built in small pieces, so the hall never stutters while it happens.
  async prepare(run, view) {
    const { glow, light, calm, scene } = this;
    const { renderer } = run;
    const { group, screen } = arena(glow, { light });
    this.screen = screen;
    scene.add(group);
    await breath();
    const people = crowd(glow, { light });
    scene.add(people.group);
    this.people = people.count;
    await breath();
    this.dancer = new Dancer(glow, { light, calm });
    scene.add(this.dancer.group, lights(glow, { light }));
    // Keeps what is already drawn behind an open door, see doorway.js.
    this.gap = new Mesh(new PlaneGeometry(1, 1).rotateY(Math.PI), new MeshBasicMaterial({ colorWrite: false }));
    this.gap.renderOrder = -10;
    scene.add(this.gap);
    this.fit({ width: 1.7, height: 2.3 });
    this.move(0.016);
    await breath();
    if (this.gone) return;
    scene.add(this.spill);
    await renderer.compileAsync(scene, view);
    scene.remove(this.spill);
    if (this.gone) return;
    // Everything goes to the graphics card one by one, on a single point of the picture, with
    // the hall drawn again right after. So neither this nor the first real look is felt.
    const parts = [];
    scene.traverse((node) => { if (node.isMesh || node.isPoints) parts.push(node); });
    for (const part of parts) {
      if (!run.size || this.gone) break;
      const { frustumCulled, visible } = part;
      part.frustumCulled = false; part.visible = true;
      part.layers.set(ALONE); view.layers.set(ALONE);
      renderer.setScissorTest(true);
      renderer.setScissor(0, 0, 1, 1);
      renderer.render(scene, view);
      renderer.setScissorTest(false);
      part.layers.set(0); view.layers.set(0);
      part.frustumCulled = frustumCulled; part.visible = visible;
      run.draw();
      await breath();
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
    this.gap.scale.set(door.width, door.height, 1);
    this.gap.position.set(0, door.height / 2, -0.046);
    this.scene.add(wall, leaf);
  }

  start() { this.video.play(); }
  stop() { this.video.pause(); this.video.hide(); }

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
    const bar = beat % 64;
    const swell = (from, to) => Math.max(0, Math.min(1, (bar - from) * 1.2, (to - bar) * 0.8));
    glow.uFire.value = calm ? 0 : Math.max(swell(15.5, 18), swell(31.5, 33.5), swell(47.5, 50), swell(0, 2.5)) * (0.75 + 0.25 * glow.uPulse.value);
    glow.uConfetti.value = calm ? 0 : Math.max(swell(0, 22), swell(32, 46)) * 0.9;
    glow.uLaser.value = calm ? 0.25 : Math.max(swell(8, 31), swell(40, 63));
    // Colours melt from one set to the next.
    const turn = Math.floor(beat / 16);
    const mix = Math.min(1, (beat / 16 - turn) * 8);
    const [now, before] = [PALETTES[turn % 4], PALETTES[(turn + 3) % 4]];
    glow.uColors.value.forEach((slot, index) => slot.set(...now[index].map((value, channel) => before[index][channel] + (value - before[index][channel]) * mix)));
    const [a, b] = glow.uColors.value;
    glow.uScreenGlow.value.copy(a).lerp(b, 0.5 + 0.5 * Math.sin(beat * 0.3)).multiplyScalar(0.75).addScalar(0.3).multiplyScalar(0.95 + 0.15 * glow.uPulse.value);
    const go = beat * (calm ? 0.1 : 0.4);
    glow.uPool.value.forEach((slot, index) => slot.set(Math.sin(go * (0.5 + index * 0.07) + index * 2.1) * 40, -82 + Math.cos(go * (0.4 + index * 0.05) + index * 1.3) * 34, 12 + index, 1 + 0.35 * glow.uPulse.value * (index % 2 === Math.floor(beat) % 2 ? 1 : 0)));
    this.dancer.step(beat, this.clock);
  }

  step(delta, at, { swing, away }) {
    this.move(delta);
    this.uSwing.value = swing;
    this.melt = this.video.ready ? Math.min(1, this.melt + delta / 0.9) : 0;
    this.screen.material.uniforms.uLive.value = this.melt * this.melt * (3 - 2 * this.melt);
    // Behind the door it is only a thump, in the open it is a stadium.
    const deep = Math.max(0, Math.min(1, -at.z / PASSAGE));
    const near = Math.max(0, 1 - Math.hypot(at.x, Math.max(0, at.z)) / 9);
    this.video.hear(away ? 0.32 + 0.68 * deep * deep : 0.32 * swing * near);
  }

  // "through": seen from the hall. "gap": the door stands open behind you.
  look({ gap, through }) {
    this.gap.visible = gap;
    this.leaf.visible = !gap && !through;
  }
  place(view, size, box) { this.video.place(view, size, box); }

  dispose() {
    this.gone = true;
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

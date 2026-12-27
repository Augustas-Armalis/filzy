/*
  Everything you hear out there but the song itself, made in the browser: the hum
  and the heartbeat of the way in, the lamp, the curtain, the bang, the crowd.
  Nothing is downloaded. "context" was opened by the press that brought you here.
*/
export function createSound(context) {
  if (!context) return null;
  const now = () => context.currentTime;
  const gain = (value, to) => { const made = context.createGain(); made.gain.value = value; if (to) made.connect(to); return made; };
  const filter = (type, frequency, Q, to) => { const made = context.createBiquadFilter(); made.type = type; made.frequency.value = frequency; made.Q.value = Q; if (to) made.connect(to); return made; };
  // Never louder than this, whatever comes together.
  const limit = context.createDynamicsCompressor();
  limit.threshold.value = -14; limit.ratio.value = 12; limit.attack.value = 0.004; limit.release.value = 0.25;
  const out = gain(0.8, limit);
  limit.connect(context.destination);

  const hiss = context.createBuffer(1, context.sampleRate * 3, context.sampleRate);
  { const data = hiss.getChannelData(0); for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1; }
  const noise = (to, { loop = false, at = now(), length = 1 } = {}) => { const source = context.createBufferSource(); source.buffer = hiss; source.loop = loop; source.connect(to); source.start(at, Math.random() * 1.5); if (!loop) source.stop(at + length); return source; };
  const tone = (to, type, frequency, { at = now(), length = 0 } = {}) => { const made = context.createOscillator(); made.type = type; made.frequency.value = frequency; made.connect(to); made.start(at); if (length) made.stop(at + length); return made; };
  const fall = (param, from, to, at, length) => { param.setValueAtTime(from, at); param.exponentialRampToValueAtTime(Math.max(0.0001, to), at + length); };

  // The passage is long and bare.
  const hall = context.createConvolver();
  { const length = Math.floor(context.sampleRate * 2.4); const room = context.createBuffer(2, length, context.sampleRate); for (let side = 0; side < 2; side += 1) { const data = room.getChannelData(side); for (let i = 0; i < length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3.2; } hall.buffer = room; }
  hall.connect(gain(0.5, out));
  const deep = gain(1, out); deep.connect(hall);

  let bed = null;
  let beat = 0;
  let creak = 0;
  const open = () => {
    if (bed) return;
    // A low hum that never quite agrees with itself, a thin high one, and people far away.
    const low = gain(0.0001, out); const dull = filter("lowpass", 110, 2.5, low);
    const strings = gain(0.0001, deep); const thin = filter("bandpass", 900, 0.7, strings);
    const crowd = gain(0.0001, out); const far = filter("lowpass", 240, 0.4, crowd); const mouth = filter("peaking", 620, 0.8, far); mouth.gain.value = 9;
    const wobble = gain(0.25); tone(wobble, "sine", 0.31); wobble.connect(crowd.gain);
    const hums = [41.2, 43.65, 61.8].map((frequency) => tone(dull, "sawtooth", frequency));
    const highs = [311, 329.6, 349, 466].map((frequency, index) => tone(gain(0.2, thin), "sawtooth", frequency * (1 + index * 0.0015)));
    const people = noise(mouth, { loop: true });
    bed = { low, dull, strings, thin, crowd, far, wobble, hums, highs, people };
    beat = now() + 0.6; creak = now() + 1.8;
    wobble.gain.value = 0;
  };
  const ease = (param, value, time = 0.25) => param.setTargetAtTime(value, now(), time);

  const thump = (at, strength) => {
    const level = gain(0.0001, deep); const body = tone(level, "sine", 60, { at, length: 0.4 });
    fall(body.frequency, 74, 38, at, 0.16); level.gain.setValueAtTime(0.0001, at); level.gain.exponentialRampToValueAtTime(strength, at + 0.018); level.gain.exponentialRampToValueAtTime(0.0001, at + 0.34);
  };
  const odd = [
    // Something heavy shifts, far off.
    (at) => { const level = gain(0.0001, hall); const body = filter("bandpass", 180, 7, level); noise(body, { at, length: 1.3 }); fall(body.frequency, 240, 95, at, 1.2); level.gain.setValueAtTime(0.0001, at); level.gain.exponentialRampToValueAtTime(0.9, at + 0.3); level.gain.exponentialRampToValueAtTime(0.0001, at + 1.25); },
    // A pipe is struck.
    (at) => [173, 411, 748, 1190].forEach((frequency, index) => { const level = gain(0.0001, hall); tone(level, "sine", frequency * (0.97 + Math.random() * 0.06), { at, length: 1.8 }); fall(level.gain, 0.16 / (index + 1), 0.0001, at, 1.7 - index * 0.3); }),
    // Water.
    (at) => [0, 0.21].forEach((late, index) => { const level = gain(0.0001, hall); const drop = tone(level, "sine", 900, { at: at + late, length: 0.12 }); fall(drop.frequency, 1500 - index * 300, 620, at + late, 0.05); fall(level.gain, 0.22, 0.0001, at + late, 0.1); }),
    // A door hinge, or somebody.
    (at) => { const level = gain(0.0001, hall); const body = filter("bandpass", 900, 14, level); const hinge = tone(body, "sawtooth", 95, { at, length: 1 }); hinge.frequency.setValueAtTime(88, at); hinge.frequency.linearRampToValueAtTime(142, at + 0.9); body.frequency.setValueAtTime(700, at); body.frequency.linearRampToValueAtTime(1500, at + 0.9); level.gain.setValueAtTime(0.0001, at); level.gain.linearRampToValueAtTime(0.2, at + 0.4); level.gain.linearRampToValueAtTime(0.0001, at + 0.95); },
  ];

  return {
    // Every step on the way in. "far" goes from 0 at the door to 1 at the curtain, "near" is how much of it you hear.
    walk(far, near) {
      if (context.state !== "running") return;
      open();
      ease(bed.low.gain, near * (0.05 + 0.2 * far)); ease(bed.dull.frequency, 90 + 210 * far * far);
      ease(bed.strings.gain, near * 0.16 * Math.max(0, far - 0.25) ** 1.4); ease(bed.thin.frequency, 700 + 1500 * far);
      bed.highs.forEach((high, index) => ease(high.detune, far * far * 500 + index * 12 * far));
      ease(bed.crowd.gain, near * 0.1 * far * far); ease(bed.far.frequency, 240);
      if (near < 0.3) return;
      if (now() > beat - 0.05) { const at = Math.max(now(), beat); thump(at, near * (0.35 + 0.5 * far)); thump(at + 0.2, near * (0.2 + 0.3 * far)); beat = at + 1.15 - 0.55 * far; }
      if (now() > creak) { odd[Math.floor(Math.random() * odd.length)](now() + 0.02); creak = now() + 1.5 + Math.random() * 1.9; }
    },
    // The lamp above goes out or comes on.
    buzz() { if (context.state !== "running") return; const at = now(); const level = gain(0.0001, deep); tone(filter("bandpass", 2400, 3, level), "square", 100, { at, length: 0.22 }); [0, 0.05, 0.12].forEach((late) => { level.gain.setValueAtTime(0.09, at + late); level.gain.exponentialRampToValueAtTime(0.0001, at + late + 0.035); }); },
    // Everything holds its breath.
    hush() { if (!bed) return; for (const part of [bed.low, bed.strings, bed.crowd]) { part.gain.cancelScheduledValues(now()); part.gain.setTargetAtTime(0.0001, now(), 0.05); } thump(now() + 0.35, 0.8); },
    // The big switch of a lamp.
    clunk() { if (context.state !== "running") return; const at = now(); const level = gain(0.0001, deep); noise(filter("bandpass", 1700, 1.4, level), { at, length: 0.2 }); fall(level.gain, 1.1, 0.0001, at, 0.09); const body = gain(0.0001, deep); const low = tone(body, "triangle", 130, { at, length: 0.4 }); fall(low.frequency, 150, 48, at, 0.18); fall(body.gain, 0.9, 0.0001, at, 0.34); },
    // Velvet, ropes, and a drum roll until the bang.
    curtain(time) {
      if (context.state !== "running") return;
      const at = now(); const cloth = gain(0.0001, deep); const soft = filter("bandpass", 420, 0.7, cloth);
      noise(soft, { at, length: time }); soft.frequency.setValueAtTime(260, at); soft.frequency.linearRampToValueAtTime(900, at + time * 0.6); soft.frequency.linearRampToValueAtTime(300, at + time);
      cloth.gain.setValueAtTime(0.0001, at); cloth.gain.linearRampToValueAtTime(0.3, at + time * 0.35); cloth.gain.linearRampToValueAtTime(0.0001, at + time);
      if (bed) { ease(bed.crowd.gain, 0.16, 0.9); ease(bed.far.frequency, 900, 1.2); }
    },
    roll(time) {
      if (context.state !== "running") return;
      const at = now(); const level = gain(0.0001, out); const skin = filter("bandpass", 1500, 0.5, level);
      for (let t = 0; t < time; t += 0.055) { const hit = gain(0.0001, skin); noise(hit, { at: at + t, length: 0.05 }); fall(hit.gain, 0.7 + 0.3 * Math.random(), 0.0001, at + t, 0.048); }
      level.gain.setValueAtTime(0.03, at); level.gain.linearRampToValueAtTime(0.3, at + time); level.gain.linearRampToValueAtTime(0.0001, at + time + 0.05);
      const rise = gain(0.0001, out); const up = filter("bandpass", 300, 1.5, rise); noise(up, { at, length: time }); fall(up.frequency, 260, 5200, at, time); rise.gain.setValueAtTime(0.0001, at); rise.gain.exponentialRampToValueAtTime(0.35, at + time); 
    },
    // The bang, and a hundred thousand people.
    boom() {
      if (context.state !== "running") return;
      const at = now(); const body = gain(0.0001, out); const low = tone(body, "sine", 90, { at, length: 1.9 }); fall(low.frequency, 118, 27, at, 1.1); fall(body.gain, 1.5, 0.0001, at, 1.8);
      const crack = gain(0.0001, out); noise(filter("lowpass", 3800, 0.4, crack), { at, length: 0.9 }); fall(crack.gain, 1, 0.0001, at, 0.8);
      this.cheer(1, 4.5);
      if (bed) { ease(bed.crowd.gain, 0.05, 2.5); ease(bed.far.frequency, 1300, 1); ease(bed.wobble.gain, 0.014, 1); }
    },
    cheer(strength = 0.5, time = 2) {
      if (context.state !== "running") return;
      const at = now();
      for (const [frequency, Q, level] of [[780, 0.9, 0.55], [1450, 1.1, 0.4], [2600, 1.6, 0.16]]) {
        const loud = gain(0.0001, out); const throat = filter("bandpass", frequency, Q, loud);
        noise(throat, { at, length: Math.min(time, 1.4) }); if (time > 1.4) { noise(throat, { at: at + 1.2, length: 1.5 }); noise(throat, { at: at + 2.4, length: Math.min(1.5, time - 1) }); }
        throat.frequency.setValueAtTime(frequency * 0.8, at); throat.frequency.linearRampToValueAtTime(frequency * 1.15, at + 0.35); throat.frequency.linearRampToValueAtTime(frequency * 0.85, at + time);
        loud.gain.setValueAtTime(0.0001, at); loud.gain.exponentialRampToValueAtTime(level * strength, at + 0.16); loud.gain.exponentialRampToValueAtTime(0.0001, at + time);
      }
    },
    // What was hit answers.
    ouch() { if (context.state !== "running") return; const at = now(); const level = gain(0.0001, out); const voice = tone(filter("bandpass", 1100, 1.2, level), "sawtooth", 300, { at, length: 0.5 }); fall(voice.frequency, 520, 170, at, 0.42); fall(level.gain, 0.5, 0.0001, at, 0.46); this.cheer(0.45, 1.8); },
    quack() { if (context.state !== "running") return; const at = now(); [0, 0.17].forEach((late) => { const level = gain(0.0001, out); const nose = filter("bandpass", 1300, 3.5, level); const voice = tone(nose, "sawtooth", 260, { at: at + late, length: 0.16 }); fall(voice.frequency, 330, 200, at + late, 0.14); fall(nose.frequency, 1900, 900, at + late, 0.14); level.gain.setValueAtTime(0.0001, at + late); level.gain.linearRampToValueAtTime(0.7, at + late + 0.015); level.gain.exponentialRampToValueAtTime(0.0001, at + late + 0.15); }); },
    // Out in the open you hear them all the time.
    out(level) { if (bed) ease(bed.crowd.gain, 0.05 * level, 0.6); },
    mute(on) { out.gain.setTargetAtTime(on ? 0 : 0.8, now(), 0.04); },
    stop() {
      if (!bed) return;
      const old = bed; bed = null;
      for (const part of [old.low, old.strings, old.crowd]) part.gain.setTargetAtTime(0.0001, now(), 0.12);
      for (const source of [...old.hums, ...old.highs, old.people]) source.stop(now() + 0.8);
      old.wobble.disconnect();
    },
  };
}

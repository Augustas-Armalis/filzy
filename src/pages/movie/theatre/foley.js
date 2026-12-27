/*
  The noises of things that fly through the hall, made in the browser and heard
  from where they happen. Nothing is opened before the first throw.
*/
export function createFoley() {
  let context = null;
  const build = () => {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return false;
    context = new Context();
    return true;
  };
  const noise = (length, shape) => {
    const count = Math.floor(context.sampleRate * length);
    const buffer = context.createBuffer(1, count, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < count; i += 1) data[i] = (Math.random() * 2 - 1) * shape(i / count);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.start();
    return source;
  };
  const filter = (type, frequency, Q = 0.8) => { const made = context.createBiquadFilter(); made.type = type; made.frequency.value = frequency; made.Q.value = Q; return made; };
  const gain = (value) => { const made = context.createGain(); made.gain.value = value; return made; };
  const at = ({ x, y, z }) => {
    const place = context.createPanner();
    place.panningModel = "HRTF"; place.distanceModel = "inverse"; place.refDistance = 1.6; place.rolloffFactor = 0.9;
    place.setPosition(x, y, z);
    place.connect(context.destination);
    return place;
  };
  const SOUNDS = {
    throw: (out) => { const air = filter("bandpass", 500, 1.2); air.frequency.setValueAtTime(420, context.currentTime); air.frequency.exponentialRampToValueAtTime(1500, context.currentTime + 0.16); noise(0.22, (t) => Math.sin(Math.PI * t) ** 2).connect(air).connect(gain(0.35)).connect(out); },
    // A big key going down, and its spring a moment later.
    click: (out) => {
      noise(0.022, (t) => (1 - t) ** 5).connect(filter("bandpass", 2100, 1.1)).connect(gain(0.55)).connect(out);
      const body = context.createOscillator(); const level = gain(0.32); const now = context.currentTime;
      body.frequency.setValueAtTime(170, now); body.frequency.exponentialRampToValueAtTime(82, now + 0.05); level.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
      body.connect(level).connect(out); body.start(); body.stop(now + 0.08);
      const spring = noise(0.13, (t) => (t < 0.72 ? 0 : (1 - t) ** 2 * 9)); spring.connect(filter("bandpass", 3300, 1.4)).connect(gain(0.22)).connect(out);
    },
    pop: (out) => noise(0.05, (t) => (1 - t) ** 2).connect(filter("bandpass", 1500, 0.9)).connect(gain(0.7)).connect(out),
    splash: (out) => {
      noise(0.5, (t) => (1 - t) ** 3).connect(filter("lowpass", 2600)).connect(gain(0.9)).connect(out);
      // Ice, a moment later.
      for (let i = 0; i < 5; i += 1) { const bell = context.createOscillator(); const level = gain(0); const from = context.currentTime + 0.04 + Math.random() * 0.2; bell.frequency.value = 2300 + Math.random() * 2600; level.gain.setValueAtTime(0.09, from); level.gain.exponentialRampToValueAtTime(0.0001, from + 0.07); bell.connect(level).connect(out); bell.start(from); bell.stop(from + 0.08); }
    },
    slap: (out) => {
      noise(0.09, (t) => (1 - t) ** 4).connect(filter("bandpass", 950, 0.7)).connect(gain(1.5)).connect(out);
      const body = context.createOscillator(); const level = gain(0.5); body.frequency.setValueAtTime(210, context.currentTime); body.frequency.exponentialRampToValueAtTime(70, context.currentTime + 0.1);
      level.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.12); body.connect(level).connect(out); body.start(); body.stop(context.currentTime + 0.13);
    },
  };
  return {
    get on() { return Boolean(context); },
    play(name, spot) {
      if (!context && !build()) return;
      context.resume?.();
      SOUNDS[name]?.(at(spot));
    },
    listen({ x, y, z }, yaw, pitch = 0) {
      if (!context) return;
      const ears = context.listener;
      const front = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
      ears.setPosition?.(x, y, z); ears.setOrientation?.(...front, 0, 1, 0);
    },
    close() { context?.close(); context = null; },
  };
}

/*
  A quiet room tone made in the browser: soft air and a faint projector motor.
  It has nothing to do with the film's own sound, which this page cannot touch.
  "swell" is the deep chord that plays as the lights go down: scattered notes
  that slide together into one, wide across both speakers.
*/
export function createTone() {
  let context = null;
  let level = null;

  const build = () => {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return false;
    context = new Context();
    level = context.createGain();
    level.gain.value = 0;
    level.connect(context.destination);
    // Brown noise, long enough that nobody hears it repeat.
    const seconds = 11;
    const buffer = context.createBuffer(2, context.sampleRate * seconds, context.sampleRate);
    for (let channel = 0; channel < 2; channel += 1) {
      const data = buffer.getChannelData(channel);
      let value = 0;
      for (let i = 0; i < data.length; i += 1) { value = (value + 0.02 * (Math.random() * 2 - 1)) / 1.02; data[i] = value * 3.2; }
      const blend = context.sampleRate;
      for (let i = 0; i < blend; i += 1) { const t = i / blend; data[data.length - blend + i] = data[data.length - blend + i] * (1 - t) + data[i] * t; }
    }
    const air = context.createBufferSource();
    air.buffer = buffer;
    air.loop = true;
    air.loopStart = 1;
    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 340;
    air.connect(filter).connect(level);
    const motor = context.createOscillator();
    motor.type = "triangle";
    motor.frequency.value = 48;
    const soft = context.createGain();
    soft.gain.value = 0.035;
    motor.connect(soft).connect(level);
    air.start();
    motor.start();
    return true;
  };

  const swell = () => {
    if (!context && !build()) return;
    context.resume?.();
    const now = context.currentTime + 0.04;
    const out = context.createGain();
    out.gain.setValueAtTime(0.0001, now);
    out.gain.exponentialRampToValueAtTime(0.42, now + 1.7);
    out.gain.setValueAtTime(0.42, now + 2.5);
    out.gain.exponentialRampToValueAtTime(0.0001, now + 4.8);
    const open = context.createBiquadFilter();
    open.type = "lowpass";
    open.frequency.setValueAtTime(140, now);
    open.frequency.exponentialRampToValueAtTime(1900, now + 2.1);
    open.frequency.exponentialRampToValueAtTime(260, now + 4.6);
    open.connect(out).connect(context.destination);
    [36.71, 73.42, 110, 146.83, 220, 293.66, 369.99].forEach((note, index) => {
      for (const side of [-1, 1]) {
        const voice = context.createOscillator();
        voice.type = index < 2 ? "triangle" : "sawtooth";
        voice.frequency.setValueAtTime(note * (0.72 + 0.09 * ((index * 3 + (side > 0 ? 2 : 0)) % 7)), now);
        voice.frequency.exponentialRampToValueAtTime(note * (1 + side * 0.0022), now + 2);
        const level_ = context.createGain();
        level_.gain.value = index < 2 ? 0.3 : 0.085;
        voice.connect(level_);
        if (context.createStereoPanner) { const place = context.createStereoPanner(); place.pan.value = side * Math.min(0.9, index * 0.17); level_.connect(place).connect(open); } else level_.connect(open);
        voice.start(now);
        voice.stop(now + 5);
      }
    });
  };

  // Coming in: a soft warm chord that breathes once while the lights go up.
  const welcome = () => {
    if (!context && !build()) return;
    context.resume?.();
    const now = context.currentTime + 0.05;
    const out = context.createGain();
    out.gain.setValueAtTime(0.0001, now);
    out.gain.linearRampToValueAtTime(0.1, now + 1.8);
    out.gain.setTargetAtTime(0.0001, now + 2.6, 1.3);
    const warm = context.createBiquadFilter();
    warm.type = "lowpass"; warm.frequency.value = 620;
    warm.connect(out).connect(context.destination);
    [73.42, 110, 164.81, 220, 277.18].forEach((note, index) => {
      for (const side of [-1, 1]) {
        const voice = context.createOscillator();
        voice.type = "triangle"; voice.frequency.value = note * (1 + side * 0.0016);
        const own = context.createGain(); own.gain.value = 0.34 / (1 + index * 0.5);
        voice.connect(own);
        if (context.createStereoPanner) { const place = context.createStereoPanner(); place.pan.value = side * 0.6; own.connect(place).connect(warm); } else own.connect(warm);
        voice.start(now); voice.stop(now + 9);
      }
    });
  };

  return {
    swell,
    welcome,
    // Call this from a press, or browsers keep it silent.
    play(on) {
      if (on && !context && !build()) return false;
      if (!context) return true;
      if (on) context.resume?.();
      level.gain.cancelScheduledValues(context.currentTime);
      level.gain.setTargetAtTime(on ? 0.16 : 0, context.currentTime, on ? 0.9 : 0.25);
      return true;
    },
    close() { context?.close?.(); context = null; },
  };
}

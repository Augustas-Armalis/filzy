/*
  A quiet room tone made in the browser: soft air and a faint projector motor.
  It has nothing to do with the film's own sound, which this page cannot touch.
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

  return {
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

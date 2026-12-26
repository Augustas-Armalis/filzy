/*
  Reads six colours out of the film's artwork, three across and two down. They
  light the room. The film itself cannot be read, its frame is on another site.
*/
const WARM = [0.62, 0.56, 0.5];
export const plainZones = () => Array.from({ length: 6 }, () => [...WARM]);

export function zonesFrom(data, width, height) {
  const zones = Array.from({ length: 6 }, () => [0, 0, 0, 0]);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      const [r, g, b] = [data[at], data[at + 1], data[at + 2]].map((value) => (value / 255) ** 2.2);
      const zone = zones[Math.min(2, Math.floor((x / width) * 3)) + (y < height / 2 ? 0 : 3)];
      const weight = 0.15 + Math.max(r, g, b);
      zone[0] += r * weight; zone[1] += g * weight; zone[2] += b * weight; zone[3] += weight;
    }
  }
  const colors = zones.map(([r, g, b, weight]) => [r / weight, g / weight, b / weight]);
  const light = ([r, g, b]) => r * 0.3 + g * 0.59 + b * 0.11;
  const average = colors.reduce((sum, color) => sum + light(color), 0) / 6;
  if (!(average > 0.002)) return plainZones();
  // Dark artwork still has to light a room, so every film gets the same total.
  const gain = 0.5 / average;
  return colors.map((color) => {
    const own = Math.max(0.12, light(color) * gain);
    const scale = light(color) > 0.0005 ? Math.min(own, 1.5) / light(color) : 0;
    return scale ? color.map((value) => Math.min(2.2, value * scale)) : WARM.map((value) => value * own);
  });
}

// Pulls a picture's light most of the way to plain white.
export function calmer({ zones, canvas, ...rest }) {
  const copy = document.createElement("canvas");
  copy.width = canvas.width; copy.height = canvas.height;
  const pen = copy.getContext("2d");
  pen.drawImage(canvas, 0, 0);
  pen.globalCompositeOperation = "saturation"; pen.globalAlpha = 0.7; pen.fillStyle = "#888";
  pen.fillRect(0, 0, copy.width, copy.height);
  return { ...rest, canvas: copy, zones: zones.map(([r, g, b]) => { const grey = r * 0.3 + g * 0.59 + b * 0.11; return [r, g, b].map((value, index) => value * 0.28 + grey * 0.72 * [1.05, 1, 0.94][index]); }) };
}

// One moment of the real film. A dark scene leaves the hall dark, a bright one lights it.
export function lightOf(data, width, height) {
  const zones = Array.from({ length: 6 }, () => [0, 0, 0]);
  const share = 6 / (width * height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const at = (y * width + x) * 4;
    const zone = zones[Math.min(2, Math.floor((x / width) * 3)) + (y < height / 2 ? 0 : 3)];
    for (let channel = 0; channel < 3; channel += 1) zone[channel] += (data[at + channel] / 255) ** 2.2 * share;
  }
  return zones.map((zone) => zone.map((value) => Math.min(2.4, 0.012 + value * 3.4)));
}

const middle = (zones) => zones.reduce((sum, zone) => sum + zone[0] * 0.3 + zone[1] * 0.59 + zone[2] * 0.11, 0) / zones.length;

// The picture small, as light: six colours for the walls and a copy to mirror.
// "wide" cuts the black bars off a 4:3 still.
export async function readPicture(url, { wide = false } = {}) {
  if (!url) return null;
  try {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 512; canvas.height = 288;
    const context = canvas.getContext("2d");
    const { naturalWidth: across, naturalHeight: down } = image;
    const tall = wide ? Math.min(down, (across * 9) / 16) : down;
    const from = [0, (down - tall) / 2, across, tall];
    context.drawImage(image, ...from, 0, 0, 512, 288);
    const small = document.createElement("canvas");
    small.width = 36; small.height = 20;
    const reader = small.getContext("2d", { willReadFrequently: true });
    reader.drawImage(image, ...from, 0, 0, 36, 20);
    const { data } = reader.getImageData(0, 0, 36, 20);
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum += (data[i] ** 2 * 0.3 + data[i + 1] ** 2 * 0.59 + data[i + 2] ** 2 * 0.11) / 65025;
    const zones = zonesFrom(data, 36, 20);
    return { zones, canvas, gain: Math.max(0.8, Math.min(4, (middle(zones) * 0.6) / Math.max(0.01, sum / (data.length / 4)))) };
  } catch {
    return null;
  }
}

const WIDTH = 32;
const HEIGHT = 18;
const DARK = 6;

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / (values.length || 1);

// Finds the picture inside black bars: the same trim on both sides, as shares of
// the frame. A dark scene can fake a bar, so uneven edges only count as far as
// both sides agree, and no film is trimmed past the widest real shape.
// "strict" wants every point black: a title on a dark poster is not a bar.
export function pictureBox(light, width, height, { strict = false } = {}) {
  const dark = (values) => (strict ? Math.max(...values) < 14 : mean(values) < DARK);
  const row = (y) => dark(light.slice(y * width, (y + 1) * width));
  const column = (x) => dark(Array.from({ length: height }, (_, y) => light[y * width + x]));
  const trim = (size, isDark) => {
    let edge = 0;
    while (edge < size * 0.26 && isDark(edge) && isDark(size - 1 - edge)) edge += 1;
    return edge ? (edge + 1) / size : 0;
  };
  return { x: trim(width, column), y: trim(height, row) };
}

// Null for black fades and title cards, which are nearly all black.
export function readFrame(light) {
  const lit = light.filter((value) => value > 14).length / light.length;
  return lit < 0.3 ? null : { picture: light };
}

function brightness(image, width, height, box = { x: 0, y: 0 }) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const { naturalWidth: w, naturalHeight: h } = image;
  context.drawImage(image, box.x * w, box.y * h, w * (1 - 2 * box.x), h * (1 - 2 * box.y), 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  return Array.from({ length: width * height }, (_, index) => data[index * 4] * 0.21 + data[index * 4 + 1] * 0.72 + data[index * 4 + 2] * 0.07);
}

// How far to zoom a wide picture so its own black bars fall outside a 16:9 card.
export function zoomPastBars(image) {
  try {
    const { x, y } = pictureBox(brightness(image, 160, 90), 160, 90, { strict: true });
    return 1 / (1 - 2 * Math.max(x, y));
  } catch {
    return 1;
  }
}

export function checkStill(image) {
  if (!image) return null;
  try {
    const box = pictureBox(brightness(image, 160, 90), 160, 90);
    const frame = readFrame(brightness(image, WIDTH, HEIGHT, box));
    const shape = (image.naturalWidth * (1 - 2 * box.x)) / (image.naturalHeight * (1 - 2 * box.y));
    return frame && { src: image.src, box, shape, ...frame };
  } catch {
    return null;
  }
}

export function distinctStills(stills) {
  const kept = [];
  stills.forEach((still) => {
    const twin = kept.some(({ picture }) => mean(picture.map((value, index) => Math.abs(value - still.picture[index]))) < 9);
    if (!twin) kept.push(still);
  });
  return kept;
}

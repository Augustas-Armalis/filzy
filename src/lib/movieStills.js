const WIDTH = 32;
const HEIGHT = 18;
const DARK = 6;

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / (values.length || 1);

// Describes a 32 by 18 thumbnail of a frame, given one brightness per pixel.
// Returns null for black fades and title cards, which are nearly all black.
export function readFrame(light) {
  const row = (y) => light.slice(y * WIDTH, (y + 1) * WIDTH);
  const column = (x) => Array.from({ length: HEIGHT }, (_, y) => light[y * WIDTH + x]);
  const wide = [0, 1, HEIGHT - 2, HEIGHT - 1].every((y) => mean(row(y)) < DARK);
  const narrow = !wide && [0, 1, 2, WIDTH - 3, WIDTH - 2, WIDTH - 1].every((x) => mean(column(x)) < DARK);
  const picture = light.filter((_, index) => { const y = Math.floor(index / WIDTH); return y > 2 && y < HEIGHT - 3; });
  const lit = picture.filter((value) => value > 14).length / picture.length;
  if (lit < 0.3) return null;
  return { wide, narrow, picture };
}

export function checkStill(image) {
  if (!image) return null;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.drawImage(image, 0, 0, WIDTH, HEIGHT);
    const { data } = context.getImageData(0, 0, WIDTH, HEIGHT);
    const light = Array.from({ length: WIDTH * HEIGHT }, (_, index) => data[index * 4] * 0.21 + data[index * 4 + 1] * 0.72 + data[index * 4 + 2] * 0.07);
    const frame = readFrame(light);
    return frame && { src: image.src, ...frame };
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

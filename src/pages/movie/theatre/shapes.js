/*
  Screen shapes. Vidup's frame cannot be told how to draw its picture, but it
  always fits the whole picture inside itself, so its size decides the crop.

  Original  the whole picture, whatever its shape
  Fill      no black bars, the edges are trimmed
  Wide      a 2.39:1 band, films shot wide lose their bars and nothing else

  The page does this in CSS (movie.css, data-shape). This is the same rule for
  the screens in the 3D rooms.
*/
export const SHAPES = [
  { id: "original", label: "Original" },
  { id: "fill", label: "Fill screen" },
  { id: "wide", label: "Wide 2.39:1" },
];
export const WIDE = 2.39;
export const nextShape = (id) => SHAPES[(SHAPES.findIndex((shape) => shape.id === id) + 1) % SHAPES.length].id;
export const shapeLabel = (id) => (SHAPES.find((shape) => shape.id === id) || SHAPES[0]).label;

// Pixels of Vidup's own bars that a taller frame pushes out of sight, top and bottom.
export const TRIM = 84;

// "screen" is the size of the opening in any unit. Returns the size of the
// film's frame in the same unit, and how much of the opening stays uncovered.
export function frameFit(shape, screen, { widest = WIDE, film = 0 } = {}) {
  const aspect = screen.width / screen.height;
  if (shape === "fill") {
    const width = Math.max(screen.width, screen.height * widest);
    return { width, height: (width * 9) / 16, open: { ...screen } };
  }
  if (shape === "wide") {
    const width = Math.min(screen.width, screen.height * WIDE);
    return { width, height: (width * 9) / 16, open: { width, height: width / WIDE } };
  }
  // With the film's own shape known, black bars inside the video do not shrink it.
  if (film) {
    const high = Math.min(screen.height, screen.width / film);
    const width = Math.max(high * film, (high * 16) / 9);
    return { width, height: (width * 9) / 16, open: { ...screen }, untrimmed: film < 1.7 };
  }
  // A wide opening would let a taller frame grow the picture, so it is not trimmed.
  return { width: screen.width, height: screen.height, open: { ...screen }, untrimmed: aspect > 1.8 };
}

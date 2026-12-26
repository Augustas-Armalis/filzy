/*
  Screen shapes. Vidup's frame cannot be told how to draw its picture, but it
  always fits the whole picture inside itself, so its size decides the crop.

  Auto      the whole picture, whatever its shape
  Fill      no black bars, the edges are trimmed
  Wide      a 2.39:1 band, films shot wide lose their bars and nothing else

  The page does this in CSS (movie.css, data-shape). This is the same rule for
  the screens in the 3D rooms.
*/
export const SHAPES = [
  { id: "original", label: "Auto" },
  { id: "fill", label: "Fill screen" },
  { id: "wide", label: "Wide 2.39:1" },
];
// In the theatre the cinema screen itself takes the shape. Auto is the whole film.
export const CUTS = [
  { id: "original", label: "Auto" },
  { id: "tall", label: "1.43:1", ratio: 1.43 },
  { id: "flat", label: "1.85:1", ratio: 1.85 },
  { id: "wide", label: "2.39:1", ratio: 2.39 },
];
export const cutOf = (id) => CUTS.find((cut) => cut.id === id)?.ratio || 0;
export const WIDE = 2.39;
export const nextShape = (id) => SHAPES[(SHAPES.findIndex((shape) => shape.id === id) + 1) % SHAPES.length].id;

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
  const ratio = cutOf(shape);
  if (ratio) {
    const across = Math.min(screen.width, screen.height * ratio);
    const open = { width: across, height: across / ratio };
    // The film covers the opening. Without its shape, count on the widest there is.
    const made = film || widest;
    const width = made < 16 / 9 ? (16 / 9) * Math.max(open.height, open.width / made) : Math.max(open.width, open.height * made);
    return { width, height: (width * 9) / 16, open, untrimmed: made < 1.7 };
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

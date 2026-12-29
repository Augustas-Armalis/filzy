/*
  Screen shapes. Vidup's frame cannot be told how to draw its picture, but it
  always fits the whole picture inside itself, so its size decides the crop.

  Auto      the whole picture, whatever its shape
  1.43      tall like an IMAX wall, the sides of the film are trimmed
  1.85      the usual cinema shape
  2.39      a wide band, films shot wide lose their bars and nothing else
  Fill      no black bars at all, the edges are trimmed

  The page does this in CSS (movie.css, data-shape). This is the same rule for
  the screens in the 3D rooms.
*/
export const SHAPES = [
  { id: "original", label: "Auto" },
  { id: "tall", label: "IMAX 1.43", ratio: 1.43 },
  { id: "flat", label: "1.85:1", ratio: 1.85 },
  { id: "wide", label: "2.39:1", ratio: 2.39 },
  { id: "fill", label: "Fill" },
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

/*
  A film's shape is read from its trailers, and an IMAX trailer is 1.90 while the film
  itself is wide at home (Dune: Part Two). Counting on 1.90 would leave black above and
  below it, so for a shape you picked such a film is taken for a wide one.
*/
export const filledBy = (film, widest = WIDE) => (film > 1.87 && film < 1.97 ? widest : film);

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

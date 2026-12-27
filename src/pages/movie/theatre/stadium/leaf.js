import { Group } from "three";
import { Parts } from "@/pages/movie/theatre/parts";
import { surface } from "@/pages/movie/theatre/surfaces";

/*
  An exit door as cinemas have them: black lacquer with a long pane in it, a steel
  bar to push, a plate against shoes, hinges and a closer. Both materials mirror the
  screen, so the film glides over a door as you pass, at no more than two draws each.
*/
export const coats = (shared) => ({
  lacquer: surface(shared, { tone: [0.016, 0.016, 0.017], gloss: 0.22, rough: 0.05 }),
  steel: surface(shared, { tone: [0.09, 0.09, 0.093], gloss: 0.62, rough: 0.12 }),
});

// Hangs on its left edge, the hall is on its +z side.
export function leaf({ width, height }, { lacquer, steel }) {
  const middle = width / 2;
  const [bar, plate, thick] = [1.02, 0.3, 0.08];
  const [front, rim] = [thick / 2, 0.13];
  const slab = new Parts().box(width, height, thick, middle, height / 2, 0);
  // Square edges: rounded ones this thin only flicker.
  // A raised border round a sunken field, with a dark pane on the side of the bar's lock.
  const field = [plate + 0.09, bar - 0.13];
  for (const [low, high] of [field, [bar + 0.13, height - 0.12]]) {
    const [wide, tall] = [width - rim * 2, high - low];
    for (const side of [-1, 1]) slab.box(0.022, tall, 0.02, middle + side * (wide / 2), (low + high) / 2, front, { shade: 1.5 });
    for (const y of [low, high]) slab.box(wide, 0.022, 0.02, middle, y, front, { shade: 1.5 });
  }

  const metal = new Parts();
  metal.box(width - 0.06, plate, 0.006, middle, plate / 2 + 0.03, front + 0.003);
  // The bar: a rail on the door, two ends, and the part that gives.
  metal.box(width * 0.82, 0.075, 0.03, middle, bar, front + 0.015, { round: 0.01, segments: 2, shade: 0.55 });
  for (const side of [-1, 1]) metal.box(0.07, 0.095, 0.085, middle + side * width * 0.4, bar, front + 0.042, { round: 0.016, segments: 3 });
  metal.box(width * 0.72, 0.05, 0.045, middle, bar, front + 0.066, { round: 0.02, segments: 4 });
  // The pane's edge.
  const [x, low, high] = [width - rim - 0.17, bar + 0.27, height - 0.27];
  for (const side of [-1, 1]) metal.box(0.012, high - low, 0.014, x + side * 0.085, (low + high) / 2, front + 0.004);
  for (const y of [low, high]) metal.box(0.182, 0.012, 0.014, x, y, front + 0.004);
  for (const y of [0.28, height / 2, height - 0.28]) metal.box(0.024, 0.12, 0.03, 0.004, y, front, { round: 0.01, segments: 2 });
  metal.box(0.26, 0.065, 0.055, 0.24, height - 0.055, front + 0.028, { round: 0.012, segments: 2, shade: 0.8 });

  const group = new Group();
  group.add(slab.mesh(lacquer), metal.mesh(steel));
  return group;
}

/*
  What it hangs in: two jambs and a head as deep as the wall, a lip round them on the
  hall's side, and a steel strip to step over. "put" adds a block to the frames of all
  doors, or to the steel of all, in metres from this door's middle.
*/
export function frame({ width, height }, deep, put) {
  const [post, lip] = [0.09, 0.035];
  for (const side of [-1, 1]) {
    put("frames", post, height + post, deep, side * (width / 2 + post / 2), (height + post) / 2, 0.05 - deep / 2);
    put("frames", lip, height + post + lip, 0.05, side * (width / 2 + post + lip / 2), (height + post + lip) / 2, 0.06);
  }
  put("frames", width + post * 2, post, deep, 0, height + post / 2, 0.05 - deep / 2);
  put("frames", width + (post + lip) * 2, lip, 0.05, 0, height + post + lip / 2, 0.06);
  put("steel", width, 0.012, Math.min(deep, 0.16), 0, 0.006, 0);
}

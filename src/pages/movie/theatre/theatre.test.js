import { describe, expect, it } from "vitest";
import { Matrix4, PerspectiveCamera, Vector3 } from "three";
import { aimAt, clampSeat, eyeOf, fitRoom, flatView, overview, priceOf, ROOMS, roomById, rowZ, screenOf, seatNear, seatPosition, seatsPerRow, seatView, seatX, viewFrom, wallOf, windowOf } from "@/pages/movie/theatre/rooms";
import { applyMatrix, cssMatrix, frameMatrix, multiply } from "@/pages/movie/theatre/projection";
import { CUTS, filledBy, frameFit, SHAPES } from "@/pages/movie/theatre/shapes";
import { buildPremiereUrl, countdownText, lengthOf, parsePremiere, premiereState, quickTimes, stampOf, timeOf, whenText } from "@/pages/movie/theatre/premiere";

describe("rooms and seats", () => {
  it.each(ROOMS.map((room) => [room.name, room]))("%s has a sane layout", (_, room) => {
    const screen = screenOf(room);
    expect(screen.width / screen.height).toBeCloseTo(room.aspect, 5);
    expect(screen.width).toBeLessThan(room.room.width);
    expect(screen.bottom + screen.height).toBeLessThan(room.room.height);
    const last = seatPosition(room, { row: room.seats.rows - 1, seat: 1 });
    expect(Math.abs(last.x) + room.seats.pitch / 2).toBeLessThan(room.room.width / 2);
    expect(clampSeat(room, room.best)).toEqual(room.best);
    for (let seat = 2; seat <= seatsPerRow(room); seat += 1) expect(seatX(room, seat) - seatX(room, seat - 1)).toBeGreaterThan(0.5);
    expect(seatX(room, 1)).toBeCloseTo(-seatX(room, seatsPerRow(room)), 6);
  });

  it("keeps seats inside the room whatever a link says", () => {
    const room = roomById("noir");
    expect(clampSeat(room, { row: 99, seat: -4 })).toEqual({ row: 8, seat: 1 });
    expect(clampSeat(room, { row: "x", seat: undefined })).toEqual(room.best);
    expect(roomById("nowhere")).toBe(ROOMS[0]);
  });

  it("finds every seat again from its place on the map", () => {
    for (const room of ROOMS) {
      for (const seat of [1, 4, seatsPerRow(room)]) {
        const x = seatX(room, seat);
        expect(seatNear(room, x + 0.05, rowZ(room, 2, x) - 0.05)).toEqual({ row: 2, seat });
      }
    }
  });

  it("shows a bigger screen from the front than from the back", () => {
    for (const room of ROOMS) {
      const front = viewFrom(room, { row: 0, seat: room.best.seat });
      const back = viewFrom(room, { row: room.seats.rows - 1, seat: room.best.seat });
      expect(front.degrees).toBeGreaterThan(back.degrees);
      expect(front.metres).toBeLessThan(back.metres);
    }
  });
});

describe("tickets and the way in", () => {
  it("asks the most for the best seat and never less than something", () => {
    for (const room of ROOMS) {
      const best = priceOf(room, room.best);
      for (const row of [0, room.seats.rows - 1]) for (const seat of [1, seatsPerRow(room)]) {
        expect(priceOf(room, { row, seat })).toBeLessThan(best);
        expect(priceOf(room, { row, seat })).toBeGreaterThan(0);
      }
    }
  });
  it("shows the whole screen from the top of the hall, inside its walls", () => {
    for (const room of ROOMS) for (const aspect of [0.46, 0.75, 1.6, 2.2]) for (const fly of [0, 0.5, 1]) {
      const { eye, pitch, lens } = overview(room, aspect, fly);
      const { bottom, height } = screenOf(room);
      expect(eye.y).toBeLessThan(room.room.height);
      expect(eye.y).toBeGreaterThan(rowZ(room, 0) ? 1 : 0);
      expect(lens).toBeLessThan(105);
      if (!fly) expect(Math.atan2(bottom + height - eye.y, eye.z)).toBeLessThan(pitch + (lens * Math.PI) / 360);
    }
  });
});

const cameraAt = (eye, aim, lens, width, height) => {
  const camera = new PerspectiveCamera(lens, width / height, 0.1, 200);
  camera.rotation.order = "YXZ";
  camera.position.set(eye.x, eye.y, eye.z);
  camera.rotation.set(aim.pitch, aim.yaw, 0);
  camera.updateMatrixWorld();
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  return camera;
};

describe("projection", () => {
  it("multiplies like three.js", () => {
    const a = new Matrix4().makePerspective(-1, 1, 1, -1, 1, 10);
    const b = new Matrix4().makeRotationY(0.4).setPosition(1, 2, 3);
    multiply(a.elements, b.elements).forEach((value, index) => expect(value).toBeCloseTo(new Matrix4().multiplyMatrices(a, b).elements[index], 10));
  });

  it("puts the frame's corners exactly where the room draws the screen", () => {
    const viewport = { width: 1440, height: 900 };
    for (const room of ROOMS) {
      const screen = screenOf(room);
      for (const seat of [room.best, { row: 0, seat: 1 }, { row: room.seats.rows - 1, seat: seatsPerRow(room) }]) {
        const eye = eyeOf(room, seat);
        const camera = cameraAt(eye, aimAt(eye, { x: 0, y: screen.middle, z: 0 }), 60, viewport.width, viewport.height);
        const scale = screen.width / 1280;
        const matrix = frameMatrix(multiply(camera.projectionMatrix.elements, camera.matrixWorldInverse.elements), { left: -screen.width / 2, top: screen.bottom + screen.height, scale }, viewport);
        for (const [px, py] of [[0, 0], [1280, 0], [0, screen.height / scale], [1280, screen.height / scale], [500, 200]]) {
          const seen = new Vector3(-screen.width / 2 + px * scale, screen.bottom + screen.height - py * scale, 0).project(camera);
          const placed = applyMatrix(matrix, px, py);
          expect(placed.w).toBeGreaterThan(0);
          expect(placed.x).toBeCloseTo(((seen.x + 1) / 2) * viewport.width, 3);
          expect(placed.y).toBeCloseTo(((1 - seen.y) / 2) * viewport.height, 3);
        }
        expect(cssMatrix(matrix)).toMatch(/^matrix3d\((-?[\d.e-]+,){15}-?[\d.e-]+\)$/);
      }
    }
  });

  const cornersOf = (room, view, aspect) => {
    const camera = cameraAt(view.eye, view, view.lens, aspect * 1000, 1000);
    const half = Math.tan((view.lens * Math.PI) / 360);
    camera.projectionMatrix.elements[8] = view.shiftX / (half * aspect);
    camera.projectionMatrix.elements[9] = view.shiftY / half;
    const { width, bottom, height } = screenOf(room);
    return [[-1, 0], [1, 0], [-1, 1], [1, 1]].map(([side, up]) => new Vector3((side * width) / 2, bottom + up * height, 0).project(camera));
  };

  it("frames the whole screen from every good seat, on wide and tall windows", () => {
    for (const room of ROOMS) {
      for (const aspect of [16 / 9, 0.75]) {
        const corners = cornersOf(room, seatView(room, { row: room.seats.rows - 1, seat: room.best.seat }, aspect), aspect);
        for (const { x, y } of corners) { expect(Math.abs(x)).toBeLessThanOrEqual(1); expect(Math.abs(y)).toBeLessThanOrEqual(1); }
      }
    }
  });

  it("keeps the screen upright and centred, and lifts it when asked", () => {
    const room = roomById("colossus");
    const [lowLeft, lowRight, topLeft, topRight] = cornersOf(room, seatView(room, room.best, 1.6, { lift: 0 }), 1.6);
    expect(lowLeft.x).toBeCloseTo(topLeft.x, 6);
    expect(lowRight.x).toBeCloseTo(topRight.x, 6);
    expect(lowLeft.y + topLeft.y).toBeCloseTo(0, 1);
    const lifted = cornersOf(room, seatView(room, room.best, 1.6, { lift: 0.2 }), 1.6);
    expect((Math.min(...lifted.map((c) => c.y)) + Math.max(...lifted.map((c) => c.y))) / 2).toBeCloseTo(0.2, 5);
  });

  it("never opens the lens wider than allowed", () => {
    expect(seatView(roomById("colossus"), { row: 0, seat: 1 }, 0.46).lens).toBeCloseTo(96);
  });

  it("fills the window exactly with the room switched off", () => {
    for (const room of ROOMS) {
      const corners = cornersOf(room, flatView(room, room.aspect, screenOf(room)), room.aspect);
      for (const { x, y } of corners) { expect(Math.abs(x)).toBeCloseTo(1, 5); expect(Math.abs(y)).toBeCloseTo(1, 5); }
    }
  });
});

describe("screen shapes", () => {
  const picture = (fit, aspect) => { const width = Math.min(fit.width, fit.height * aspect); return { width, height: width / aspect }; };
  it("fills any screen for normal and wide films", () => {
    for (const width of [1.43, 16 / 9, 2.17, 2.39, 3.5]) {
      for (const film of [16 / 9, 1.85, 2.39]) {
        const seen = picture(frameFit("fill", { width, height: 1 }), film);
        expect(seen.width).toBeGreaterThanOrEqual(width - 1e-9);
        expect(seen.height).toBeGreaterThanOrEqual(1 - 1e-9);
      }
    }
  });
  it("cuts a wide band that wide films fill exactly", () => {
    const fit = frameFit("wide", { width: 16, height: 9 });
    expect(fit.open.width / fit.open.height).toBeCloseTo(2.39);
    expect(picture(fit, 2.39)).toEqual(fit.open);
    expect(frameFit("wide", { width: 4, height: 1 }).open.height).toBeCloseTo(1);
  });
  it("fills an IMAX wall with a wide film whose trailer was made for IMAX", () => {
    const wall = { width: 38.8, height: 27.1 };
    for (const [trailer, film] of [[1.905, 2.39], [2.4, 2.39], [1.85, 1.85], [0, 2.39]]) {
      const fit = frameFit("tall", wall, { film: filledBy(trailer) });
      const seen = picture(fit, film);
      expect(seen.width).toBeGreaterThanOrEqual(fit.open.width - 1e-6);
      expect(seen.height).toBeGreaterThanOrEqual(fit.open.height - 1e-6);
    }
  });
  it("leaves the picture alone in its original shape", () => {
    expect(frameFit("original", { width: 16, height: 9 })).toMatchObject({ width: 16, height: 9 });
  });
  it("offers the cinema shapes in the normal player as well", () => {
    expect(SHAPES.filter(({ ratio }) => ratio)).toMatchObject(CUTS.filter(({ ratio }) => ratio).map(({ id, ratio }) => ({ id, ratio })));
  });
});

describe("premiere links", () => {
  const now = Date.UTC(2026, 11, 26, 18, 0);
  const at = Date.UTC(2026, 11, 27, 19, 30);
  const film = { id: "tt0816692", mediaType: "movie" };

  it("survives the round trip", () => {
    const link = buildPremiereUrl(film, { room: "palace", row: 4, at }, "https://filzy.site/movie?view=tv");
    expect(link).toBe("https://filzy.site/movie?id=tt0816692&type=movie&room=palace&row=E&at=20261227T1930Z");
    expect(parsePremiere(new URL(link).search, now)).toEqual({ at, room: "palace", row: 4 });
  });
  it("keeps the episode of a series", () => {
    expect(buildPremiereUrl({ id: "tt1", mediaType: "tv", season: 2, episode: 5 }, { room: "vilnia", row: 0, at }, "https://filzy.site/movie")).toContain("season=2&episode=5&room=vilnia&row=A");
  });
  it("ignores broken links and repairs bad rooms and rows", () => {
    for (const bad of ["", "?at=", "?at=tomorrow", "?at=20260231T1200Z", "?at=20301227T1930Z", "?at=20261227T2560Z"]) expect(parsePremiere(bad, now)).toBeNull();
    expect(parsePremiere("?at=20261227T1930Z&room=x&row=Z", now)).toEqual({ at, room: "vilnia", row: 13 });
    expect(parsePremiere("?at=20261227T1930Z&room=noir&row=%3Cb%3E", now)).toEqual({ at, room: "noir", row: 4 });
    expect(timeOf(stampOf(at))).toBe(at);
  });
  it("counts down, lets late arrivals join, then ends", () => {
    const premiere = { at };
    expect(premiereState(null, now).phase).toBe("none");
    expect(premiereState(premiere, at - 1500)).toMatchObject({ phase: "waiting", left: 2 });
    expect(premiereState(premiere, at, 9000)).toMatchObject({ phase: "running", elapsed: 0 });
    expect(premiereState(premiere, at + 754_000, 9000)).toMatchObject({ phase: "running", elapsed: 754 });
    expect(premiereState(premiere, at + 9_000_000, 9000).phase).toBe("over");
    expect(premiereState(premiere, at + 4 * 3_600_000).phase).toBe("over");
  });
  it("reads runtimes and writes times", () => {
    expect([lengthOf("169 min"), lengthOf("2h 49min"), lengthOf("2h"), lengthOf("")]).toEqual([10_140, 10_140, 7200, 0]);
    expect([countdownText(5), countdownText(605), countdownText(7325), countdownText(90_000), countdownText(200_000)]).toEqual(["0:05", "10:05", "2:02:05", "1 day 1 h", "2 days 7 h"]);
    const local = new Date(2026, 11, 26, 20, 0).getTime();
    expect(whenText(new Date(2026, 11, 26, 21, 0).getTime(), local, "en-GB")).toBe("Today 21:00");
    expect(whenText(new Date(2026, 11, 27, 9, 5).getTime(), local, "en-GB")).toBe("Tomorrow 09:05");
    for (const time of quickTimes(local)) expect(time.at).toBeGreaterThan(local);
  });
});

describe("the hall switched off", () => {
  it("gives the film the whole window in every hall", () => {
    for (const room of ROOMS) for (const aspect of [390 / 844, 4 / 3, 16 / 9, 2.4]) {
      const open = windowOf(screenOf(room), aspect);
      expect(open.width).toBeLessThanOrEqual(screenOf(room).width + 1e-9);
      expect(open.height).toBeLessThanOrEqual(screenOf(room).height + 1e-9);
      const view = flatView(room, aspect, open);
      const tall = 2 * view.eye.z * Math.tan((view.lens * Math.PI) / 360);
      expect(tall).toBeCloseTo(open.height, 6);
      expect(tall * aspect).toBeCloseTo(open.width, 6);
    }
  });
});

describe("a screen that changes shape", () => {
  const ratios = CUTS.filter(({ ratio }) => ratio);
  it("cuts the first hall's screen to every shape, at its full width", () => {
    const room = ROOMS[0];
    for (const { ratio } of ratios) {
      const cut = fitRoom(room, 0, ratio);
      const [wall, screen] = [wallOf(cut), screenOf(cut)];
      expect(screen.width / screen.height).toBeCloseTo(ratio);
      expect(screen.width).toBeCloseTo(screenOf(room).width);
      expect(screen.bottom).toBeCloseTo(wall.bottom);
      expect(wall.bottom + wall.height).toBeLessThan(cut.room.height);
    }
  });
  it.each(ROOMS.slice(1))("keeps its own screen whatever shape is picked: $name", (room) => {
    for (const { id, ratio } of ratios) {
      expect(fitRoom(room, 2.37, ratio)).toBe(room);
      const { open } = frameFit(id, screenOf(room), { film: 1.85 });
      expect(open.width / open.height).toBeCloseTo(ratio);
      expect(open.width).toBeLessThanOrEqual(screenOf(room).width + 1e-9);
      expect(open.height).toBeLessThanOrEqual(screenOf(room).height + 1e-9);
    }
  });
  it("fills the whole IMAX wall at 1.43:1", () => {
    const imax = screenOf(roomById("colossus"));
    expect([imax.width, Math.round(imax.height)]).toEqual([38.8, 27]);
    const { open } = frameFit("tall", imax, { film: 2.39 });
    expect([open.width, open.height]).toEqual([imax.width, imax.height].map((side) => expect.closeTo(side)));
  });
  it("only the first hall takes the film's shape by itself", () => {
    expect(ROOMS.map((room) => fitRoom(room, 2.37).aspect)).toEqual([2.39, 1.43, 2.39, 1.85]);
  });
  it("covers the whole screen with the film, whatever its shape", () => {
    for (const film of [1.33, 1.66, 1.78, 1.85, 2.2, 2.39]) for (const { id, ratio } of ratios) {
      const fit = frameFit(id, { width: ratio * 10, height: 10 }, { film });
      const [width, height] = film < 16 / 9 ? [fit.height * film, fit.height] : [fit.width, fit.width / film];
      expect(width).toBeGreaterThanOrEqual(fit.open.width - 1e-9);
      expect(height).toBeGreaterThanOrEqual(fit.open.height - 1e-9);
      expect(Math.min(width / fit.open.width, height / fit.open.height)).toBeCloseTo(1);
    }
  });
});

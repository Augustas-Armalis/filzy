import { tv } from "@/lib/tv";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Armchair, ArrowLeft, AudioLines, CalendarClock, CupSoda, EyeOff, Footprints, LampCeiling, ListVideo, Maximize, Mic, MicOff, Minimize, Move3d, Pause, Play, Popcorn, SlidersHorizontal, Users, Vibrate, Volume2, VolumeX, X } from "lucide-react";
import { formatRuntime } from "@/lib/movie";
import { calm as wantsCalm } from "@/pages/movie/motion";
import { Artwork, icon, TitleArt } from "@/pages/movie/parts";
import { filmShape } from "@/lib/movieStills";
import { calmer, readPicture } from "@/pages/movie/theatre/colors";
import { blurOf, deviceTier, LIFT, RoomEngine } from "@/pages/movie/theatre/engine";
import { createFoley } from "@/pages/movie/theatre/foley";
import { Head, HostBar } from "@/pages/movie/theatre/HostBar";
import { useNames } from "@/pages/movie/theatre/names";
import { PremierePanel, ReelPanel, RoomPanel } from "@/pages/movie/theatre/Panels";
import { groupView, hostKey, isTaken, keepHost, keepMe, newParty, PartyLine, readMe, seatsNear, showSpot } from "@/pages/movie/theatre/party";
import { buildPremiereUrl, countdownText, lengthOf, premiereState, whenText } from "@/pages/movie/theatre/premiere";
import { CINEMA, openCinema } from "@/pages/movie/theatre/cinema";
import { askToMove, canMove, followPhone, handheld, mayMove, steady } from "@/pages/movie/theatre/motion";
import { cssMatrix, frameMatrix, inSight, multiply, outlineOf } from "@/pages/movie/theatre/projection";
import { clampSeat, fitRoom, flatView, hallDepth, nearestFormat, overview, priceOf, ROOMS, roomById, seatName, seatPosition, screenOf, seatsTotal, seatView, viewFrom, wallOf, windowOf } from "@/pages/movie/theatre/rooms";
import { SeatMap } from "@/pages/movie/theatre/SeatMap";
import { cutOf, CUTS, filledBy, frameFit, TRIM } from "@/pages/movie/theatre/shapes";
import { createMirror, LIVE, RAYS } from "@/pages/movie/theatre/mirror";
import { createTone } from "@/pages/movie/theatre/tone";
import { MouseHold } from "@/pages/movie/theatre/mouse";
import { isBehind } from "@/pages/movie/theatre/stadium/doors";
import { Doorway } from "@/pages/movie/theatre/stadium/doorway";
import { Stick } from "@/pages/movie/theatre/Stick";
import { stillOf, Trailer } from "@/pages/movie/theatre/Trailer";
import { Voice } from "@/pages/movie/theatre/voice";
import { isTurned, turnDrag } from "@/pages/movie/theatre/turned";
import { cn } from "@/lib/cn";
import "@/pages/movie/theatre/theatre.css";

/*
  The cinema around the player. Layers, from the bottom up:

    the film's frame   where Screen.jsx put it, only its CSS transform changes
    the slate          the film's artwork, and its trailer while you choose
    the canvas         the hall and the friends in it, see-through exactly where the screen is
    the guard          takes every press, so none reaches Vidup's frame
    Screen's overlay   the usual player controls, laid on the cinema screen
    this interface

  Steps: "tour" stands at the top of the hall and picks a seat, "seats" sits in
  it to try the view, "watch" plays the film. Each step is one entry in the
  browser's history, so Back walks out the same way you came in.
*/
const FEEL_KEY = "afilm-hall-feel";
const PLACE_KEY = "afilm-room-place";
const FEEL = { room: true, lights: 0, glow: true, shine: false, rows: true, extras: false, swell: true, full: true, move: null, bass: 80, power: 80, volume: 100 };
// W A S D fly, Space climbs, Shift sinks.
const WINGS = { KeyW: [0, 0, 1], KeyS: [0, 0, -1], KeyA: [-1, 0, 0], KeyD: [1, 0, 0], Space: [0, 1, 0], ShiftLeft: [0, -1, 0], ShiftRight: [0, -1, 0] };
const STEER = 0.0021;
// The film reaches a hair past its opening, so no black line shows around it.
const PAST = 1.006;
const DARK = 240;
const NONE = [];
const LONG = 1280;
const PANE = { width: 480, height: 270 };
// Light that has already hit a wall or the floor, as a part of what left the screen.
const BOUNCE = 0.0045;
// The real film is far brighter than a still of it, and its light goes round the whole room.
const FLOOD = 0.0045;
// How far you can turn your head, sideways and up, in each step.
// While the film plays a hand may tremble this much before the view follows.
const SLACK = 0.03;
// The parts of the controls in the hall that you drag.
const SLIDERS = ["seek", "dim", "volume"];
// Your head turns back to the film this long after you last moved it.
const REST = 3000;
// Nobody moves for this long: everything that is not the film or the hall fades away.
const STILL = { mouse: 1200, else: 3000 };
// A slider you clicked lets go by itself after this long.
const STUCK = 650;
// What you can throw, with its key, and how long until the next one.
const THROWS = [["KeyE", "E", "Popcorn", Popcorn, 320], ["KeyQ", "Q", "Your drink", CupSoda, 700], ["KeyR", "R", "A slipper", Footprints, 700]];
// The house lights the host switches on for everyone.
const LIT = 70;
const NECK = { tour: [0.95, 0.5], seats: [2.7, 1.1], watch: [2.7, 1.1] };
// A shared film takes a moment to load, so it is opened a little ahead.
const LEAD = 3;
// Further apart than this and a friend's film is moved to the host's spot.
const APART = 6;

const read = (key, fallback) => { try { return { ...fallback, ...JSON.parse(window.localStorage.getItem(key)) }; } catch { return fallback; } };
const keep = (key, value) => { try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* Storage is optional. */ } };
const wait = (ms) => new Promise((resolve) => { window.setTimeout(resolve, ms); });
const between = (low, high, value) => Math.max(low, Math.min(high, value));
const same = (a, b) => a?.row === b?.row && a?.seat === b?.seat;
// Black over the whole page while the player moves between the page and the hall.
function blackout() {
  const node = document.createElement("div");
  node.className = "af-blackout";
  document.body.append(node);
  const fade = (from, to, duration) => { node.style.opacity = to; return Promise.race([node.animate([{ opacity: from }, { opacity: to }], { duration, easing: "ease-in-out" }).finished.catch(() => {}), wait(duration + 120)]); };
  return { fade, remove: () => node.remove() };
}
const touch = () => window.matchMedia("(pointer: coarse)").matches;
// Safari on iPhone and iPad gives a frame no way to switch its sound on from out here.
const apple = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

// For the feel of a ticket. It is struck through because nothing here costs anything.
const Price = ({ room, seat }) => <span className="af-price"><s>{priceOf(room, seat)} €</s> Free</span>;

export function Theatre({ remote, stage, frame, media, details, phase, clock, tuning, onTuned, shape, shaping, onShape, captions, controls, resumeAt, stand, premiere, onPremiere, onStep, onWake, onPress, onStart, onHold, onLed, onFocusFilm, onClose, onFail, full, onFull }) {
  const holder = useRef(null);
  const slate = useRef(null);
  const veil = useRef(null);
  const root = useRef(null);
  const pane = useRef(null);
  const guard = useRef(null);
  const lightSwitch = useRef(null);
  const slid = useRef(0);
  const engine = useRef(null);
  const camera = useRef(null);
  const [step, setStep] = useState("tour");
  const [place, setPlace] = useState(() => {
    if (premiere) { const room = roomById(premiere.room); return { room: room.id, seat: clampSeat(room, { row: premiere.row, seat: premiere.seat ?? room.best.seat }) }; }
    const saved = read(PLACE_KEY, { room: ROOMS[0].id });
    const room = roomById(saved.room);
    return { room: room.id, seat: clampSeat(room, saved.room === room.id ? saved.seat : room.best) };
  });
  const [ready, setReady] = useState(false);
  const [feel, setFeel] = useState(() => ({ ...read(FEEL_KEY, FEEL), room: true, lights: 0 }));
  const [panel, setPanel] = useState("");
  const [lean, setLean] = useState(1);
  const [fly, setFly] = useState(0);
  // The seat under the pointer, in the hall or on the map.
  const [aimed, setAimed] = useState(null);
  const [trailerOn, setTrailerOn] = useState(false);
  const [sound, setSound] = useState(!apple);
  const [halted, setHalted] = useState(false);
  // Which trailer you picked, and those YouTube would not play.
  const [tape, setTape] = useState(0);
  const [lost, setLost] = useState([]);
  // A trailer has run, so the lights stay half down while the next one loads.
  const [rolled, setRolled] = useState(false);
  // House lights you chose before the film: null leaves them to the hall.
  const [dim, setDim] = useState(null);
  // Everything out of sight but the hall and the film.
  const [clear, setClear] = useState(false);
  // You are up in the projection booth.
  const [booth, setBooth] = useState(false);
  // The keys to fly with are only shown the first time.
  const [novice, setNovice] = useState(() => { try { return !localStorage.getItem("afilm-flown"); } catch { return false; } });
  const boothing = useRef(false);
  // Waiting for a tap on the trailer itself, where the browser allows its sound no other way.
  const [asking, setAsking] = useState(false);
  const refused = useRef(apple);
  const [flying, setFlying] = useState(false);
  // Whether the page holds the mouse while you fly, see mouse.js.
  const mouse = useRef(null);
  const [grip, setGrip] = useState("");
  const asked = useRef(false);
  const paused = useRef(null);
  const hush = useRef(() => {});
  // Out through an exit door, and that door shut behind you.
  const [outside, setOutside] = useState(false);
  const [apart, setApart] = useState(false);
  const [song, setSong] = useState({ on: true, asking: false });
  const [edge, setEdge] = useState(false);
  const [away, setAway] = useState(false);
  const [size, setSize] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const [now, setNow] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);
  const [shapeOfFilm, setShapeOfFilm] = useState(0);
  const hall = useCallback((id) => fitRoom(roomById(id), shapeOfFilm), [shapeOfFilm]);
  const cut = captions ? 0 : cutOf(shape);
  const room = useMemo(() => fitRoom(roomById(place.room), shapeOfFilm, cut), [cut, place.room, shapeOfFilm]);
  const { seat } = place;
  const calm = useMemo(wantsCalm, []);
  const tone = useRef(null);
  const look = useRef({ yaw: 0, pitch: 0 });
  // What the moving phone adds to it.
  const swing = useRef({ yaw: 0, pitch: 0 });
  const phoneable = useMemo(canMove, []);
  const [moving, setMoving] = useState(false);
  const [askFirst, setAskFirst] = useState(false);
  const [moveNote, setMoveNote] = useState("");
  const drag = useRef(null);
  // Said by hand: a browser that takes the mouse in the middle of a drag keeps showing the closed hand.
  const letGo = useCallback(() => { drag.current = null; if (guard.current) guard.current.dataset.drag = ""; }, []);
  const busy = useRef(false);
  const flight = useRef(null);
  const halo = useRef(null);
  const gloss = useRef(null);
  const rays = useRef(null);
  const mirror = useRef(null);
  const closing = useRef(false);
  const push = useRef({ side: 0, ahead: 0, up: 0 });
  const cinema = useRef(null);
  const sayNow = useRef(() => {});
  // Watching together: everybody under the link's code, see party.js.
  const party = premiere?.party || "";
  const hosting = useMemo(() => Boolean(party && hostKey(party)), [party]);
  const [people, setPeople] = useState([]);
  const [show, setShow] = useState(null);
  const [me, setMe] = useState(readMe);
  const [mic, setMic] = useState(false);
  const [gather, setGather] = useState(false);
  const [word, setWord] = useState("");
  const line = useRef(null);
  const throwIt = useRef(null);
  const voice = useRef(null);
  const spare = useRef(null);
  // "first" until the room gave you a seat, then "exact", or "near" when yours was taken.
  const sitting = useRef({ mode: "first", good: null, asked: "" });
  const sent = useRef(null);
  const applied = useRef(0);
  const opened = useRef(0);
  const lead = useRef(LEAD);
  const [boom, setBoom] = useState(false);
  const [boomNote, setBoomNote] = useState("");
  // What the host has set for everyone: lights, trailer, screen shape, countdown.
  const [orders, setOrders] = useState(null);
  // The film is on but this browser wants one press before it plays sound.
  const [knock, setKnock] = useState(false);
  const reelTime = useRef(0);
  const reelSay = useRef(null);
  const [reelClock, setReelClock] = useState({ time: 0, duration: 0 });
  const foley = useRef(null);
  const aimAt = useRef(() => {});
  const dotAt = useRef(() => {});
  useEffect(() => () => { mirror.current?.remove(); mirror.current = null; }, []);
  const begun = useRef(false);
  const latest = useRef({});
  const aspect = size.width / size.height;
  const playing = phase === "playing";
  // Standing up does not stop the film.
  // A trailer in the middle of the film: the film is held where it was, and the hall is
  // as it was before it began. With friends in, the host's trailer interrupts for everyone.
  const [reelsOn, setReelsOn] = useState(false);
  const cutIn = phase === "held" && (party && !hosting ? Boolean(show && !show.playing && orders?.since > show.since + 150) : reelsOn);
  const running = phase !== "poster" && !cutIn;
  useEffect(() => { if (["poster", "loading", "queued", "playing"].includes(phase)) setReelsOn(false); }, [phase]);
  const seated = step === "watch";
  const flat = seated && !feel.room;
  const length = clock.duration || lengthOf(details.runtime);
  // Once the host has started the film, its place counts and not the time in the link.
  const host = useMemo(() => people.find((person) => person.host) || null, [people]);
  // A countdown the host has started counts before the time in the link. And while
  // the host is here, nothing starts before they say so.
  const gong = !show && orders?.start > now ? orders.start : 0;
  const planned = premiereState(premiere, now, length);
  const event = show ? { phase: "running", left: 0, elapsed: Math.floor(showSpot(show, now)), paused: !show.playing }
    : gong ? { phase: "waiting", left: Math.ceil((gong - now) / 1000), elapsed: 0 }
      : party && host && planned.phase === "running" ? { phase: "waiting", left: 0, elapsed: 0 } : planned;
  const soon = phase === "poster" && event.phase === "waiting";
  // The host never has to wait, the film starts for everyone when they say so.
  const waiting = soon && !hosting;
  const here = useMemo(() => people.filter((person) => person.hall === place.room), [people, place.room]);
  // The seat this showing has given you, beside the others.
  const mine = useMemo(() => { const my = here.find((person) => person.me); return my ? { row: my.row, seat: my.seat } : null; }, [here]);
  const trailers = details.trailers || [];
  // The host's word on the trailer and the lights goes for everyone.
  const led = Boolean(party && orders);
  const cueAt = Math.min(led ? orders.tape || 0 : tape, Math.max(0, trailers.length - 1));
  // One that will not play makes room for the next.
  const reelAt = trailers.length ? trailers.map((_, i) => (cueAt + i) % trailers.length).find((i) => !lost.includes(trailers[i].id)) ?? -1 : -1;
  const showTrailer = ready && !calm && (!seated || flying || waiting || cutIn || Boolean(party)) && !running && reelAt >= 0;
  const stopped = led ? orders.reel === 2 : halted;
  const houseLights = led && orders.lights != null ? orders.lights : null;
  // Up while people walk in, half down once you sit, off when the film starts, a
  // little up in a pause. What you or the host choose counts before all of that.
  const pausing = ["paused", "held", "ended"].includes(phase);
  const own = feel.lights / 100;
  const house = gather ? 0.55 : houseLights != null ? houseLights / 100 : running ? Math.max(own, pausing ? 0.16 : 0) : dim != null ? dim / 100 : seated ? 0.34 : step === "seats" ? 0.4 : rolled && !stopped ? 0.35 : 1;
  const mirrored = LIVE && feel.glow && !flat && !apart && !touch() && deviceTier() !== "light";
  const polished = mirrored && Boolean(feel.shine);

  // The film itself lights the hall while it plays.
  const shining = RAYS && feel.glow && !flat && !apart && deviceTier() !== "light" && (playing || trailerOn);

  /* The film's frame, the slate and the controls follow the hall's camera. */

  // With the hall off the film may use the whole window, not only the hall's screen.
  const screen = useMemo(() => (flat ? windowOf(wallOf(room), aspect) : screenOf(room)), [aspect, flat, room]);
  const fit = useMemo(() => {
    // A hair wider than the film was measured, so a picked shape is filled to its very edge.
    const known = filledBy(shapeOfFilm, media.mediaType === "tv" ? 2 : undefined);
    const film = cut ? known && Math.max(known, nearestFormat(known)) * 1.015 : captions || flat ? 0 : room.fitted ? room.aspect : shapeOfFilm > 2.1 ? shapeOfFilm : 0;
    const made = frameFit(cut ? shape : "original", screen, { widest: media.mediaType === "tv" ? 2 : undefined, film });
    // What you see of the film itself, without any black above and below it.
    const high = Math.min(made.open.height, made.width / (shapeOfFilm || (media.mediaType === "tv" ? 16 / 9 : 1.85)));
    return { ...made, open: { ...made.open, middle: screen.middle }, picture: { width: made.open.width, height: high, middle: screen.middle } };
  }, [captions, cut, flat, room, shapeOfFilm, media.mediaType, screen, shape]);
  // While you choose the screen's shape you sit still, so every shape is seen from
  // the same place. You move once you are done.
  const held = shaping && seated && !flat && !touch();
  const layout = useCallback(() => {
    const view = camera.current;
    if (!view || !slate.current) return;
    const put = (node, long, width, height, middle, trim = 0) => {
      const scale = width / long;
      const [across, down] = [`${long}px`, `${Math.round(height / scale + trim * 2)}px`];
      if (node.style.width !== across) node.style.width = across;
      if (node.style.height !== down) node.style.height = down;
      const matrix = frameMatrix(view.matrix, { left: -width / 2, top: middle + height / 2 + trim * scale, scale }, view.size);
      node.style.transform = cssMatrix(matrix);
      return matrix;
    };
    // Once a part of the film lies beside or behind you Chrome misjudges where it is,
    // compares that with the box around whatever cuts it, and stops drawing the film if
    // the two do not meet. So a flat layer does the cutting then, and two lines without
    // any width stretch the box around its shape to the whole window.
    const pane = (node, width, height, middle) => {
      const seen = outlineOf(view.matrix, { left: -width / 2, right: width / 2, top: middle + height / 2, bottom: middle - height / 2 }, view.size).map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`);
      node.parentElement.style.clipPath = seen.length > 2 ? `polygon(${[...seen, seen[0], "0 0", seen[0], "100% 100%"].join(", ")})` : "polygon(0 0, 100% 100%, 0 0)";
    };
    const long = touch() ? LONG * 0.75 : LONG;
    const now = (name, goal) => engine.current?.springs[name].value || goal;
    const trim = captions || fit.untrimmed ? 0 : TRIM;
    const centre = now("openMiddle", screen.middle);
    // Only what the screen shows of the film may shine. The rest would light the
    // hall from behind its walls, so it is cut off the frame itself.
    const part = [1, 1];
    if (frame.current) {
      const [filmWidth, filmHeight] = [now("filmWidth", fit.width), now("filmHeight", fit.height)];
      const matrix = put(frame.current, long, filmWidth, filmHeight, centre, trim);
      const [across, down] = [parseFloat(frame.current.style.width), parseFloat(frame.current.style.height)];
      const perPixel = filmWidth / long;
      part[0] = Math.min(1, now("openWidth", fit.open.width) / perPixel / across);
      part[1] = Math.min(1, now("openHeight", fit.open.height) / perPixel / down);
      // One pixel more than the opening, so no gap shows along the edge.
      const [side, edge] = [(across * (1 - part[0])) / 2 - 1, (down * (1 - part[1])) / 2 - 1];
      const whole = (shining && engine.current?.behind) || inSight(matrix, { left: side, top: edge, right: across - side, bottom: down - edge }, view.size);
      frame.current.style.setProperty("--seen", whole ? `inset(${edge.toFixed(1)}px ${side.toFixed(1)}px)` : "none");
      if (whole) frame.current.parentElement.style.clipPath = ""; else pane(frame.current, (across - side * 2) * perPixel, (down - edge * 2) * perPixel, centre);
    }
    const [slateWidth, slateHeight] = [now("openWidth", screen.width), now("openHeight", screen.height)];
    const lies = put(slate.current, long, slateWidth, slateHeight, centre);
    const flush = (shining && engine.current?.behind) || inSight(lies, { left: 0, top: 0, right: long, bottom: parseFloat(slate.current.style.height) }, view.size);
    slate.current.style.overflow = flush ? "" : "visible";
    if (flush) slate.current.parentElement.style.clipPath = ""; else pane(slate.current, slateWidth, slateHeight, centre);
    // Turn away from the screen and the film goes on behind the picture of the hall,
    // as large as the window. You never see it there, but its light still falls on
    // every seat and wall.
    const behind = shining && engine.current?.behind;
    if (behind) for (const node of [frame.current, slate.current]) if (node) {
      const { width, height } = view.size;
      const [across, down] = [parseFloat(node.style.width), parseFloat(node.style.height)];
      const [seenAcross, seenDown] = node === frame.current ? part : [1, 1];
      const scale = Math.max(width / (across * seenAcross), height / (down * seenDown));
      node.style.transform = `translate(${((width - across * scale) / 2).toFixed(1)}px, ${((height - down * scale) / 2).toFixed(1)}px) scale(${scale.toFixed(4)})`;
    }
    if (rays.current) {
      // Blurs over the whole window, with a hole where the film is.
      const [w, h] = [now("openWidth", fit.open.width) / 2, now("openHeight", fit.open.height) / 2];
      const { width, height } = view.size;
      const hole = outlineOf(view.matrix, { left: -w, right: w, top: centre + h, bottom: centre - h }, view.size);
      // The hole is a pixel larger than the film. A light on top of the film's own
      // edge would draw a bright line around the picture.
      const [midX, midY] = [0, 1].map((axis) => hole.reduce((sum, point) => sum + point[axis], 0) / (hole.length || 1));
      const rim = hole.map(([x, y]) => `${(x + Math.sign(x - midX) * 1.2).toFixed(1)}px ${(y + Math.sign(y - midY) * 1.2).toFixed(1)}px`);
      const cut = !behind && hole.length > 2 ? `polygon(evenodd, 0 0, ${width}px 0, ${width}px ${height}px, 0 ${height}px, 0 0, ${rim.join(", ")}, ${rim[0]})` : "";
      const { step: blur, count } = blurOf(view.size);
      const near = rays.current;
      const { boost = 1, aside = 0 } = engine.current || {};
      const chain = (lift) => { const each = (lift ** (1 / count)).toFixed(3); return Array(count).fill(`blur(${blur}px) brightness(${each})`).join(" "); };
      [[near, behind ? 1 : LIFT * boost, 1], [near.nextElementSibling, 2.2, behind ? 0 : aside]].forEach(([sheet, lift, strength]) => {
        const filter = chain(lift);
        sheet.style.display = strength > 0.01 ? "" : "none";
        sheet.style.opacity = strength.toFixed(2);
        sheet.style.clipPath = cut;
        if (sheet.dataset.filter !== filter) { sheet.dataset.filter = filter; sheet.style.webkitBackdropFilter = filter; sheet.style.backdropFilter = filter; }
      });
    }
    if (mirrored) {
      // The film's own light around the screen, and its mirror image in the floor.
      const lay = (node, left, top, width, height) => {
        const scale = width / long;
        node.style.width = `${long}px`; node.style.height = `${Math.round(height / scale)}px`;
        node.style.transform = cssMatrix(frameMatrix(view.matrix, { left, top, scale }, view.size));
      };
      const [open, tall] = [now("openWidth", fit.open.width), now("openHeight", fit.open.height)];
      const reach = screen.height * 0.45;
      const [w, h] = [open + reach * 2, tall + reach * 2];
      if (halo.current) lay(halo.current, -w / 2, centre + h / 2, w, h);
      const [x, y] = [((reach - 0.03) / w) * 100, ((reach - 0.03) / h) * 100];
      if (halo.current) halo.current.style.clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${x}% ${y}%, ${100 - x}% ${y}%, ${100 - x}% ${100 - y}%, ${x}% ${100 - y}%, ${x}% ${y}%)`;
      if (!polished || !gloss.current) return;
      // The mirror image starts right under the screen. A real floor would first
      // mirror the bare wall, and from most seats show nothing of the film.
      lay(gloss.current, -open / 2 - 1, centre + tall / 2, open + 2, tall * 2);
      mirror.current ||= createMirror();
      mirror.current.size(gloss.current.offsetWidth, gloss.current.offsetHeight);
      // Only as far as the polished floor goes, or it would shine through the seats and walls beside it.
      const floor = engine.current?.floor();
      if (floor) {
        const { half, high, deep, eye } = floor;
        const scale = (open + 2) / long;
        const near = Math.min(deep, eye.z - 0.3);
        const points = [[-half, 0], [half, 0], [half, near], [-half, near]].map(([px, pz]) => {
          const t = eye.z / Math.max(0.01, eye.z - pz);
          return [(eye.x + (px - eye.x) * t + open / 2 + 1) / scale, (centre + tall / 2 - (eye.y + (high - eye.y) * t)) / scale];
        });
        gloss.current.style.clipPath = eye.y > high + 0.05 && near > 0.1 ? `polygon(${points.map(([px, py]) => `${px.toFixed(1)}px ${Math.max(tall / scale, py).toFixed(1)}px`).join(", ")})` : "inset(100%)";
      }
    }
  }, [captions, fit, frame, mirrored, polished, screen, shining]);
  const layoutNow = useRef(layout);
  layoutNow.current = layout;
  // A reopened frame is a new element, so it needs its place again at once.
  useLayoutEffect(() => { if (ready) layout(); });

  /* The hall itself. */

  const goTo = useCallback((target = latest.current, options = {}) => {
    const run = engine.current;
    if (!run || flight.current || latest.current.gather) return;
    const { room: here, seat: chair, step: at, flat: bare, fit: film, aspect: window_, lean: zoom, fly: ahead } = target;
    const settle = { time: 1.05, instant: calm, ...options };
    run.drifting = at === "tour" && !latest.current.moving;
    if (at === "tour") {
      const { spare, ...view } = overview(here, window_, ahead);
      run.aim({ ...view, shiftY: Math.tan((view.lens * Math.PI) / 360) * (window_ < 1 ? -spare : 0) }, settle);
      run.seat(null);
      return;
    }
    run.seat(chair);
    if (bare) { run.aim(flatView(here, window_, film.open), settle); return; }
    const tall = window_ < 1;
    const view = seatView(here, chair, window_, at === "seats" ? { lift: tall ? 0.3 : 0.27, margin: 1.36 } : { lift: tall ? 0.1 : 0.07, ...(here.fixed ? { on: film.picture, margin: 1.03 } : {}) });
    const lens = (Math.atan(Math.tan((view.lens * Math.PI) / 360) * zoom) * 360) / Math.PI;
    run.aim({ ...view, lens }, settle);
  }, [calm]);

  latest.current = { cutIn, watching: false, away, tuning, remote, trailers, reelAt, clear, moving, room, seat, step, fit, aspect, lean, fly, feel, playing, running, hall, panel, phase, event, show, orders, stopped, houseLights, trailerOn, sound, asking, aimed, flat, host, onFocusFilm, onWake, gather, hosting, party, people, me, mic, clock, place };

  useEffect(() => {
    let gone = false;
    const canvas = document.createElement("canvas");
    canvas.className = "af-room__canvas";
    canvas.setAttribute("aria-hidden", "true");
    holder.current.append(canvas);
    let run;
    try {
      run = new RoomEngine(canvas, {
        calm,
        light: deviceTier() === "light",
        onPlace: (matrix, box) => { camera.current = { matrix, size: box }; layoutNow.current(); },
        onLost: () => onFail(),
        // The seat you look at lights up, a click sits you down in it.
        onFly: () => { if (touch()) return; const run = engine.current; const box = run?.size; if (run?.beyond?.away || mouse.current?.state !== "held") aimAt.current(null); else if (box) dotAt.current(box.width / 2, box.height / 2); },
        // In the booth stands a desk with real keys, you walk up to it and press them.
        onBooth: (on) => { setBooth(on); if (on) deskNow.current(); },
        onTarget: (hit) => { const node = root.current; if (!node) return; if (hit?.id !== "volume") latest.current.remote?.quiet(); node.dataset.target = !hit ? "" : hit.where === "window" || hit.id === "screen" || hit.id === "sheet" ? "" : hit.far ? "far" : "on"; },
      });
    } catch {
      canvas.remove();
      onFail();
      return undefined;
    }
    engine.current = run;
    run.beyond = new Doorway(run, {
      calm, light: deviceTier() === "light" || touch(), host: holder.current, cover: guard.current, fade,
      onAway: (on) => { setOutside(on); setAimed(null); },
      onAlone: setApart,
      onHush: (on) => hush.current(on),
      onSound: (now) => {
        // A tap on the player needs the pointer, and afterwards it is yours again.
        if (asked.current !== now.asking && flight.current && !touch()) { if (now.asking) mouse.current?.rest(); else mouse.current?.take(); }
        asked.current = now.asking;
        setSong(now);
      },
    });
    if (import.meta.env.DEV) window.afRoom = run;
    const measure = () => {
      const node = stage.current;
      if (!node?.clientWidth) return;
      const box = document.documentElement.classList.contains("af-cinema") ? { width: node.clientWidth, height: node.clientHeight } : { width: window.innerWidth, height: window.innerHeight };
      run.resize(box.width, box.height);
      setSize((old) => (old.width === box.width && old.height === box.height ? old : box));
    };
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(stage.current);
    const black = blackout();
    // The first hall takes the film's own shape, so that has to be known first.
    // When that takes too long you go in anyway, and the screen takes its shape later.
    const measured = filmShape(trailers.map(({ id }) => id)).catch(() => 0);
    measured.then((late) => { if (!gone && late) setShapeOfFilm(late); });
    const shaped = Promise.race([measured, wait(2600).then(() => 0)]);
    Promise.all([shaped, black.fade(0, 1, calm ? 120 : 320)]).then(async ([found]) => {
      if (gone) return;
      if (found) setShapeOfFilm(found);
      await wait(20);
      if (gone) return;
      run.show(latest.current.room);
      const { width, height, middle } = screenOf(latest.current.room);
      run.set({ house: 0, glow: 0, curtain: 0, openWidth: width, openHeight: height, openMiddle: middle, presence: 1 }, { instant: true });
      goTo(latest.current, { instant: true });
      // You come in from above, in the dark, and the lights go up.
      if (!calm) { run.springs.y.value += 2.4; run.springs.pitch.value -= 0.16; run.springs.lens.value *= 0.84; }
      onStep("tour");
      setReady(true);
      run.start();
      if (latest.current.feel.swell && !calm) { tone.current ||= createTone(); tone.current.welcome(); }
      window.setTimeout(black.remove, 80);
    });
    return () => {
      gone = true;
      black.remove();
      watcher.disconnect();
      run.dispose();
      canvas.remove();
      engine.current = null;
      camera.current = null;
      tone.current?.close();
      cinema.current?.close();
      cinema.current = null;
      foley.current?.close();
      foley.current = null;
      tone.current = null;
      if (frame.current) { frame.current.style.transform = ""; frame.current.style.width = ""; frame.current.style.height = ""; frame.current.style.removeProperty("--seen"); frame.current.parentElement.style.clipPath = ""; }
    };
  }, []);

  // The film page stays underneath, so keep keys and screen readers out of it.
  useEffect(() => {
    const quiet = [];
    for (let node = stage.current?.parentElement; node?.parentElement && node.tagName !== "MAIN"; node = node.parentElement) {
      for (const other of node.parentElement.children) if (other !== node && !other.inert) { other.inert = true; quiet.push(other); }
    }
    return () => { for (const other of quiet) other.inert = false; };
  }, [stage]);

  const fade = useCallback((from, to, duration) => {
    const node = veil.current;
    if (!node) return Promise.resolve();
    node.getAnimations().forEach((old) => old.cancel());
    node.style.opacity = to;
    const run = node.animate([{ opacity: from }, { opacity: to }], { duration: calm ? 180 : duration, easing: to ? "ease-in" : "cubic-bezier(0.3, 0, 0.3, 1)" });
    // A hidden tab pauses animations. The veil must never stay behind over a film.
    return Promise.race([run.finished.catch(() => {}), wait(duration + 120)]).then(() => run.cancel());
  }, [calm]);
  useEffect(() => { if (ready) { fade(1, 0, 1100); root.current?.focus({ preventScroll: true }); } }, [ready, fade]);

  /* Lights, curtain, people. */

  useEffect(() => {
    const run = engine.current;
    if (!ready || !run) return;
    const film = playing || phase === "loading" || phase === "queued";
    const strong = room.glow;
    run.flicker = !boom && feel.glow && (seated ? playing : trailerOn);
    // Once something plays, the house lights are down, as in a real hall: the screen is what lights it.
    run.set({ house }, { time: houseLights != null || (running && !film) ? 1.4 : film ? 2.6 : 1.1 });
    // With the film's light off, a running film leaves the hall black.
    // A trailer lights the hall just as the film does.
    run.set({ glow: seated || running || (trailerOn && shining) ? (feel.glow ? strong * (room.id === "palace" ? 0.42 : 0.75) * (shining ? 1.25 : boom ? 1 : 0.3) : 0) : step === "seats" ? strong * 0.6 : 1.9 }, { time: seated ? 1.6 : 1.4 });
    run.set({ rays: shining ? 1 : 0 }, { time: 0.7 });
    run.shared.uBounce.value = feel.glow && (seated || running || trailerOn) ? (shining ? FLOOD : BOUNCE) : 0;
    run.set({ curtain: 1 }, { time: 2.2 });
    run.shared.uLive.value = mirrored ? 1 : 0;
    if (run.shiny !== Boolean(feel.shine)) run.polish(Boolean(feel.shine));
    run.shared.uMoving.value = trailerOn || playing ? 1 : 0;
    run.set({ people: feel.extras && !flat ? 0.24 : 0, ahead: flat ? 2 : gather || (seated && !feel.rows) ? 1 : 0, presence: flat ? 0 : 1 }, { time: 0.7 });
    run.set({ openWidth: fit.open.width, openHeight: fit.open.height, openMiddle: screen.middle }, { time: 0.6 });
    run.set({ filmWidth: fit.width * PAST, filmHeight: fit.height * PAST }, { time: 0.6, instant: !run.springs.filmWidth.goal });
    run.filmed = fit.picture;
    run.reshape(room);
  }, [ready, boom, gather, house, houseLights, playing, phase, running, screen, seated, step, room, feel, flat, fit, trailerOn, mirrored, shining]);

  /* The picture on the screen lights the hall: the artwork, or stills of the trailer. */

  const artwork = details.background || details.image || media.image;
  const shown = useRef("");
  const light = useCallback(async (urls, options) => {
    const wanted = [urls].flat().filter(Boolean);
    shown.current = wanted[0];
    // Some pictures may not be read from here. The next one lights the hall instead.
    for (const url of wanted) {
      const picture = await readPicture(url, { wide: /ytimg/.test(url), ...options });
      if (shown.current !== wanted[0]) return;
      // A film that plays has other colours than its poster, so only a hint of them stays.
      if (picture) { engine.current?.picture(latest.current.running ? calmer(picture) : picture, { time: 1.6 }); return; }
    }
  }, []);
  const first = trailers[Math.max(0, reelAt)]?.id;
  const hushed = useCallback(() => { refused.current = true; setSound(false); }, []);
  const heard = useCallback(() => { refused.current = false; setAsking(false); setSound(true); }, []);
  const changeSound = useCallback(() => {
    quieted.current = latest.current.sound;
    if (latest.current.asking) { setAsking(false); return; }
    if (!latest.current.sound && refused.current) { setHalted(false); setAsking(true); return; }
    setSound(!latest.current.sound);
  }, []);
  useEffect(() => { if (trailerOn) setRolled(true); else { setHalted(false); setAsking(false); } }, [trailerOn]);
  // Some browsers want one press on the page before a trailer may speak. Any press will do.
  const quieted = useRef(false);
  useEffect(() => {
    if (!trailerOn || sound || apple || quieted.current || !refused.current) return undefined;
    const speak = () => { refused.current = false; setSound(true); };
    window.addEventListener("pointerup", speak, { once: true, capture: true });
    window.addEventListener("keyup", speak, { once: true, capture: true });
    return () => { window.removeEventListener("pointerup", speak, { capture: true }); window.removeEventListener("keyup", speak, { capture: true }); };
  }, [sound, trailerOn]);
  // Play or pause the trailer. With friends in, the host does it for everybody.
  const haltReel = useCallback(() => {
    const { hosting: own, party: together, host: boss, stopped: still_ } = latest.current;
    if (!together) { setHalted((on) => !on); return; }
    if (own) line.current?.hall({ reel: still_ ? 1 : 2, at: Math.round(reelTime.current * 10) / 10 });
    else if (boss) sayNow.current(`${boss.name} runs the trailer`);
  }, []);
  // Another trailer, by its place in the list. With friends in, the host picks it for everybody.
  const changeTape = useCallback((index) => {
    const { hosting: own, party: together, host: boss, trailers: all } = latest.current;
    if (!all.length) return;
    const next = ((index % all.length) + all.length) % all.length;
    setLost([]);
    if (!together) { setHalted(false); setTape(next); } else if (own) line.current?.hall({ tape: next, reel: 1, at: 0 });
    else if (boss) sayNow.current(`${boss.name} runs the trailer`);
  }, []);
  // Anywhere in the trailer. The host takes everybody along.
  const seekReel = useCallback((time) => {
    const { hosting: own, party: together, host: boss, stopped: still_ } = latest.current;
    if (together && !own) { if (boss) sayNow.current(`${boss.name} runs the trailer`); return; }
    reelTime.current = time;
    setReelClock((old) => ({ ...old, time }));
    reelSay.current?.seek(time);
    if (together) line.current?.hall({ reel: still_ ? 2 : 1, at: Math.round(time * 10) / 10 });
  }, []);
  // The film waits where it is, and the trailer comes on. Playing the film again ends it.
  const cutTo = useCallback((index) => {
    const { hosting: own, party: together, host: boss, phase: at, running: on, trailers: all } = latest.current;
    if (!all.length) return;
    if (together && !own) { if (boss) sayNow.current(`${boss.name} runs the trailer`); return; }
    if (on) {
      if (at !== "held") onHold();
      setReelsOn(true);
      sayNow.current("The film waits here. Press play to go back to it");
    }
    // Friends hear about the pause first.
    if (together && on) window.setTimeout(() => changeTape(index), 500); else changeTape(index);
  }, [changeTape, onHold]);
  const failed = useCallback((id) => setLost((old) => (old.includes(id) ? old : [...old, id])), []);
  const still = useCallback((url) => light(url, { wide: true }), [light]);
  useEffect(() => { if (ready && !boom && !trailerOn && artwork) light([artwork, details.image, media.image, first && stillOf(first, "hq2")]); }, [artwork, details.image, first, light, media.image, ready, running, boom, trailerOn]);

  // Whoever comes in through a link is in the hall before the film's page is known.
  const reels = trailers.map(({ id }) => id).join();
  useEffect(() => {
    if (!ready || shapeOfFilm || !reels) return undefined;
    let gone = false;
    filmShape(reels.split(",")).then((found) => { if (!gone && found) setShapeOfFilm(found); }).catch(() => {});
    return () => { gone = true; };
  }, [ready, reels, shapeOfFilm]);

  /* The camera. A resize is not a move, so it jumps. */

  const shownSize = useRef(size);
  useEffect(() => {
    if (!ready) return;
    const resized = shownSize.current !== size;
    shownSize.current = size;
    if (!held || resized) goTo(latest.current, resized ? { instant: true } : {});
  }, [ready, goTo, held, step, seat, flat, fit, size]);
  // The wheel and two fingers should answer at once.
  useEffect(() => { if (ready) goTo(latest.current, { time: 0.4 }); }, [ready, goTo, lean, fly]);
  const face = useCallback((time = 0.45) => { look.current.yaw = 0; look.current.pitch = 0; swing.current.yaw = 0; swing.current.pitch = 0; setAway(false); engine.current?.look(0, 0, { time: calm ? 0.01 : time }); }, [calm]);
  useEffect(() => { face(0.6); }, [face, step, seat.row, seat.seat, flat]);
  useEffect(() => { if (ready) onStep(flying ? "fly" : step); }, [step, ready, flying]);
  useEffect(() => { keep(PLACE_KEY, place); }, [place]);
  // Every film starts in the dark, so the lights are never remembered.
  useEffect(() => { keep(FEEL_KEY, { ...feel, lights: 0 }); }, [feel]);

  // The last hall you asked for wins. Pressing again while one opens is never lost.
  const headed = useRef("");
  const chooseRoom = useCallback(async (id) => {
    headed.current = id;
    if (busy.current || id === latest.current.room.id) return;
    busy.current = true;
    stopFlying.current();
    setAimed(null);
    await fade(0, 1, DARK);
    const run = engine.current;
    if (!run) return;
    veil.current.style.opacity = 1;
    const next = latest.current.hall(headed.current);
    const goal = screenOf(next);
    run.show(next);
    run.set({ openWidth: goal.width, openHeight: goal.height, openMiddle: goal.middle, curtain: 1 }, { instant: true });
    setPlace({ room: next.id, seat: { ...next.best } });
    onShape("original");
    setLean(1); setFly(0);
    face(0.01);
    await wait(30);
    goTo({ ...latest.current, room: next, seat: next.best, fly: 0 }, { instant: true });
    await wait(60);
    busy.current = false;
    await fade(1, 0, 520);
    if (headed.current !== latest.current.room.id) chooseRoom(headed.current);
  }, [face, fade, goTo, onShape]);

  /* Walking in, sitting down, standing up, leaving. */

  const leaveNow = useCallback(async () => {
    if (closing.current) return;
    closing.current = true;
    stopFlying.current();
    await fade(0, 1, 340);
    const black = blackout();
    onClose();
    window.setTimeout(() => black.fade(1, 0, 620).then(black.remove), 60);
  }, [fade, onClose]);

  const depthOf = { tour: 1, seats: 2, watch: 3 };
  const pushStep = (depth) => { if ((window.history.state?.afRoom || 0) < depth) window.history.pushState({ ...window.history.state, afRoom: depth }, ""); };
  useEffect(() => {
    if (!ready) return undefined;
    pushStep(1);
    // Registered to run before the page's own handler, which would reset the film page.
    const pop = (popped) => {
      popped.stopImmediatePropagation();
      // Back from behind a door is back to the hall. The step you were in stays where it was.
      if (engine.current?.beyond?.turnBack()) { window.history.pushState({ ...window.history.state, afRoom: depthOf[latest.current.step] }, ""); return; }
      const depth = popped.state?.afRoom || 0;
      setPanel("");
      stopFlying.current();
      if (depth === 0) leaveNow();
      // A film that plays keeps you in your seat, so Back only stands you up.
      else setStep((at) => (depthOf[at] > depth ? (depth === 1 ? "tour" : "seats") : at));
    };
    window.addEventListener("popstate", pop, true);
    return () => window.removeEventListener("popstate", pop, true);
  }, [ready, leaveNow]);

  const leave = useCallback(() => {
    const depth = window.history.state?.afRoom || 0;
    if (!depth) { leaveNow(); return; }
    window.history.go(-depth);
    // Vidup can put entries of its own in between, so never wait for Back alone.
    window.setTimeout(leaveNow, 260);
  }, [leaveNow]);
  const goBackTo = useCallback((at) => {
    setPanel("");
    setAimed(null);
    setStep(at);
    const depth = window.history.state?.afRoom || 0;
    if (depth > depthOf[at]) window.history.go(depthOf[at] - depth);
  }, []);
  const begin = useCallback(() => {
    const { event: show, phase: at, hosting: own, party: together } = latest.current;
    // Friends wait for the host or for the time in the link. The host starts whenever they like.
    if (at !== "poster" || (!own && (show.phase === "waiting" || show.paused))) return;
    begun.current = true;
    opened.current = Date.now();
    // Whoever hosts starts it from the beginning, however late they are.
    onStart(show.phase === "running" && (latest.current.show || !together) ? show.elapsed + (together && !own ? lead.current : 0) : together ? 0 : resumeAt);
  }, [onStart, resumeAt]);
  const sit = useCallback(() => {
    setAimed(null);
    setStep("watch");
    pushStep(3);
    if (latest.current.feel.swell && latest.current.phase === "poster" && (latest.current.hosting || latest.current.event.phase !== "waiting")) { tone.current ||= createTone(); tone.current.swell(); }
    if (latest.current.cutIn) latest.current.remote.toggle(); else begin();
    window.setTimeout(onFocusFilm, 0);
  }, [begin, onFocusFilm]);

  // Along the row or up a row, past whoever sits there.
  const stepTo = (old, rows, seats) => {
    const here_ = roomById(old.room);
    let spot = old.seat;
    for (let i = 0; i < 12; i += 1) {
      const next = clampSeat(here_, { row: spot.row + rows, seat: spot.seat + seats });
      if (same(next, spot)) return old.seat;
      spot = next;
      if (!isTaken(latest.current.people, old.room, spot)) return spot;
    }
    return old.seat;
  };
  const moveSeat = useCallback((rows, seats) => setPlace((old) => ({ ...old, seat: stepTo(old, rows, seats) })), []);
  // One seat, one person. Somebody else's seat gives you the free one next to it.
  const freeSeat = useCallback((next) => {
    const { people: all, room: here_ } = latest.current;
    if (!isTaken(all, here_.id, next)) return next;
    const sitter = all.find((person) => person.hall === here_.id && person.row === next.row && person.seat === next.seat);
    sayNow.current(`${sitter?.name || "Somebody"} sits there, this one is free`);
    return seatsNear(here_, next).find((spot) => !isTaken(all, here_.id, spot)) || latest.current.seat;
  }, []);
  const chooseSeat = useCallback((next) => setPlace((old) => (same(old.seat, next) ? old : { ...old, seat: { row: next.row, seat: next.seat } })), []);
  // Down into a seat, from anywhere in the hall.
  const take = useCallback((wanted) => {
    if (latest.current.gather) return;
    const next = freeSeat(wanted);
    const from = latest.current.step;
    setAimed(null); setLean(1);
    chooseSeat(next);
    // Halfway through a film you want to sit, not to try the view.
    const on = latest.current.running;
    setStep(on ? "watch" : "seats");
    pushStep(on ? 3 : 2);
    if (from === "tour") { engine.current?.sitDown(); goTo({ ...latest.current, seat: next, step: on ? "watch" : "seats", lean: 1 }); }
    if (on) window.setTimeout(() => latest.current.onFocusFilm(), 0);
  }, [chooseSeat, freeSeat, goTo]);
  // Up from your seat while the film plays on. The browser's history is left
  // alone: going back in it could reload the film's frame.
  const rise = useCallback(() => {
    setPanel(""); setAimed(null); setFly(0); setStep("tour");
    window.setTimeout(() => root.current?.focus({ preventScroll: true }), 60);
  }, []);
  useEffect(() => { if (!stand) return undefined; stand.current = rise; return () => { stand.current = null; }; }, [rise, stand]);

  /* Flying through the hall, from any step. The film plays on. */

  const stopFlying = useRef(() => {});
  stopFlying.current = () => {
    if (!flight.current) return;
    flight.current = null;
    engine.current?.touchDown();
    setFlying(false);
    setAimed(null);
  };
  const land = useCallback((chosen) => {
    if (!flight.current) return;
    // Out of the booth in the dark, not through its wall.
    if (engine.current?.booth) {
      if (boothing.current) return;
      boothing.current = true;
      fade(0, 1, 240).then(() => { engine.current?.fromBooth(); boothing.current = false; setBooth(false); if (engine.current) engine.current.booth = false; landAt.current(chosen); return fade(1, 0, 420); });
      return;
    }
    // From behind a door the way leads back through it first.
    if (engine.current?.beyond?.turnBack()) return;
    const { step: at } = latest.current;
    if (mouse.current?.state === "held") asCursor(false);
    // While the film runs you come down to your seat, not to the plan of the hall.
    const next = chosen ? freeSeat(chosen) : at === "tour" && latest.current.running ? freeSeat(latest.current.seat) : null;
    // One move from the air into the seat, with the speed you came with.
    if (next || at !== "tour") engine.current?.sitDown();
    stopFlying.current();
    if (next && at === "tour") { take(next); return; }
    if (next) chooseSeat(next);
    goTo({ ...latest.current, seat: next || latest.current.seat });
    if (at === "watch") window.setTimeout(() => latest.current.onFocusFilm(), 150);
  }, [chooseSeat, fade, freeSeat, goTo, take]);
  const landAt = useRef(land);
  landAt.current = land;
  const takeOff = useCallback(() => {
    const run = engine.current;
    if (flight.current || !run || latest.current.flat || busy.current) return;
    flight.current = new Set();
    setPanel(""); setAway(false); setFlying(true);
    look.current.yaw = 0; look.current.pitch = 0; swing.current.yaw = 0; swing.current.pitch = 0;
    run.takeOff();
    // A remote's Back first lets go of whatever has the focus, so there nothing has.
    const listen = () => { if (tv) document.activeElement?.blur?.(); else root.current?.focus({ preventScroll: true }); };
    listen();
    // The press that got you up still hands the keys to the film, right after this.
    window.setTimeout(() => { if (flight.current) listen(); }, 60);
    // A drag that was still going on would turn you a second time, and never end.
    for (const id of fingers.current.keys()) if (guard.current.hasPointerCapture?.(id)) guard.current.releasePointerCapture(id);
    fingers.current.clear(); letGo();
    run.cursor = touch() ? false : null;
    run.call(touch() ? 7000 : 4200);
    if (!touch()) mouse.current?.take();
  }, [letGo]);
  // Up to the projection booth and back, from wherever you are.
  const goBooth = useRef(() => {});
  goBooth.current = async () => {
    const run = engine.current;
    if (boothing.current || flat || !run || run.beyond?.away || (party && !sharing)) return;
    boothing.current = true;
    // In the middle of changing halls it waits until the new one stands.
    for (let i = 0; busy.current && i < 80; i += 1) await wait(50);
    setPanel(""); setGather(false);
    const up = !run.booth;
    await fade(0, 1, 260);
    takeOff();
    if (flight.current) { if (up) run.toBooth(touch()); else run.fromBooth(); }
    await wait(90);
    boothing.current = false;
    fade(1, 0, 460);
  };
  const steering = useRef(() => {});
  const glide = useCallback((side, ahead) => { Object.assign(push.current, { side, ahead }); steering.current(); }, []);
  const lift = useCallback((up) => { push.current.up = up; steering.current(); }, []);
  useEffect(() => {
    if (!flying) return undefined;
    const steer = () => {
      const [side, up, ahead] = [0, 1, 2].map((axis) => between(-1, 1, [...flight.current || []].reduce((sum, code) => sum + WINGS[code][axis], [push.current.side, push.current.up, push.current.ahead][axis])));
      engine.current?.steer(side, up, ahead);
    };
    steering.current = steer;
    const calmDown = () => { flight.current?.clear(); steer(); };
    const press = (pressed) => {
      // With Cmd held the page is never told that a key was let go, so nothing may stay pressed.
      if (pressed.metaKey || pressed.ctrlKey) { calmDown(); return; }
      if (!flight.current || !WINGS[pressed.code]) return;
      flight.current.add(pressed.code); steer();
      if (mouse.current?.wanted && !touch()) mouse.current.take();
    };
    const release = (released) => { if (flight.current?.delete(released.code)) steer(); };
    window.addEventListener("keydown", press, true);
    window.addEventListener("keyup", release, true);
    window.addEventListener("blur", calmDown);
    return () => { window.removeEventListener("keydown", press, true); window.removeEventListener("keyup", release, true); window.removeEventListener("blur", calmDown); };
  }, [flying]);
  const landNow = useRef(land);
  landNow.current = land;
  // In your seat the mouse turns your head, as long as a film is on. C or Esc gives you the
  // cursor for the player's own bar instead, a click beside the film takes it back.
  const freed = useRef(false);
  const [free, setFree] = useState(false);
  const asCursor = (on) => { freed.current = on; setFree(on); };
  const watching = ready && seated && ["loading", "queued", "playing", "paused", "held"].includes(phase) && !flying && !flat && !gather && !panel && !tuning && !knock && !tv && !touch();
  const gazing = watching && grip === "held";
  latest.current.watching = watching;
  useEffect(() => { if (flying) return; if (watching && !freed.current) mouse.current?.take(); else mouse.current?.drop(); }, [flying, watching]);
  useEffect(() => { engine.current?.gaze(gazing); }, [gazing, ready]);
  const rest = useRef({});
  // Back to the film, slowly at first and slowly at the end, like a head does.
  const faceFilm = useRef(() => {});
  faceFilm.current = () => {
    if (flight.current || latest.current.step !== "watch") return;
    if (grab.current || drag.current) { restSoon(); return; }
    const from = { ...look.current };
    const far = Math.hypot(from.yaw, from.pitch);
    if (!far) return;
    const run = engine.current;
    run.settling = true;
    const [start, time] = [performance.now(), calm ? 1 : 900 + Math.min(900, far * 700)];
    const turn = (now) => {
      const t = Math.min(1, Math.max(0, (now - start) / time));
      const left = 1 - t * t * t * (t * (t * 6 - 15) + 10);
      look.current.yaw = from.yaw * left; look.current.pitch = from.pitch * left;
      gaze({ held: true });
      if (t < 1) rest.current.frame = requestAnimationFrame(turn); else { setAway(false); rest.current.timer = window.setTimeout(() => { run.settling = false; }, 400); }
    };
    rest.current.frame = requestAnimationFrame(turn);
  };
  const stayPut = () => { window.clearTimeout(rest.current.timer); cancelAnimationFrame(rest.current.frame); if (engine.current) engine.current.settling = false; };
  const restSoon = () => { stayPut(); rest.current.timer = window.setTimeout(() => faceFilm.current(), REST); };
  useEffect(() => { if (!seated || flying) stayPut(); return stayPut; }, [flying, seated]);
  const glance = useRef(() => {});
  glance.current = (yaw, pitch) => {
    const slower = (engine.current?.springs.lens.value || 60) / 66;
    turnBy(yaw * slower, pitch * slower);
    const off = gaze({ held: true });
    if (latest.current.away !== off > 0.5) setAway(off > 0.5);
    restSoon();
    // The dot is only there while you use it.
    if (!root.current) return;
    root.current.dataset.still = "";
    window.clearTimeout(rest.current.dot);
    rest.current.dot = window.setTimeout(() => { if (root.current) root.current.dataset.still = "yes"; }, 2400);
  };
  // Once you leave your seat the seat's own clock may not hide the dot any more.
  useEffect(() => { window.clearTimeout(rest.current.dot); if (root.current) { root.current.dataset.still = gazing ? "yes" : ""; root.current.dataset.dot = ""; } }, [gazing]);
  const turnHead = useRef(() => {});
  turnHead.current = (x, y) => {
    const [yaw, pitch] = [-between(-160, 160, x) * STEER, -between(-160, 160, y) * STEER];
    if (flight.current) engine.current?.turn(yaw, pitch); else if (engine.current?.gazing) glance.current(yaw, pitch);
  };
  useEffect(() => {
    const hold = new MouseHold(guard.current, {
      onChange: (state) => { setGrip(state); if (engine.current && !touch()) { engine.current.cursor = null; engine.current.wake(); } if (state === "held") { fingers.current.clear(); letGo(); } },
      onTurn: (x, y) => {
        // A slider in your hand moves with the mouse, and your head stays where it is.
        if (grab.current) { dragNow.current(x, y); return; }
        turnHead.current(x, y);
      },
      // On the way back from behind a door there is nothing to say about the mouse.
      onEscape: () => {
        asCursor(true);
        if (!flight.current) { hold.rest(); latest.current.onWake(); return; }
        if (engine.current?.beyond?.away) setGrip("quiet");
        landNow.current();
      },
    });
    mouse.current = hold;
    return () => { hold.dispose(); mouse.current = null; };
  }, [letGo]);

  const back = useCallback(() => {
    if (latest.current.gather) { setGather(false); return; }
    if (flight.current) { land(); return; }
    const { step: at, panel: open } = latest.current;
    if (open) { setPanel(""); if (at === "watch") onFocusFilm(); else root.current?.focus({ preventScroll: true }); return; }
    if (at === "watch" && (latest.current.running || latest.current.cutIn)) rise();
    else if (at === "watch") goBackTo("seats");
    else if (at === "seats") goBackTo("tour");
    else leave();
  }, [goBackTo, land, leave, onFocusFilm, rise]);

  useEffect(() => {
    if (!ready) return undefined;
    const press = (pressed) => {
      const { step: at, room: here, seat: chair, panel: open, phase: film, trailerOn: rolling } = latest.current;
      const { code } = pressed;
      if (latest.current.tuning) { if (code === "Escape") { pressed.preventDefault(); pressed.stopImmediatePropagation(); onTuned(); } return; }
      const stop = () => { pressed.preventDefault(); pressed.stopImmediatePropagation(); };
      // The page's own search would open behind the hall.
      if (pressed.key === "/" || ((pressed.metaKey || pressed.ctrlKey) && code === "KeyK")) { stop(); return; }
      if (pressed.metaKey || pressed.ctrlKey || pressed.altKey) return;
      if (code === "KeyH" && !pressed.target.closest?.("input")) { stop(); if (!pressed.repeat) { setPanel(""); if (latest.current.clear) { latest.current.onWake(); engine.current?.call(2600); } setClear((on) => !on); } return; }
      if (code === "Escape" && latest.current.clear) { stop(); setClear(false); return; }
      // In full screen the page hears Esc itself, and in your seat it gives you the cursor first.
      if (code === "Escape" && !pressed.repeat && engine.current?.gazing) { stop(); asCursor(true); mouse.current?.rest(); latest.current.onWake(); return; }
      if (code === "Escape") { stop(); if (!pressed.repeat) back(); return; }
      // The player around the hall knows this one.
      if (code === "KeyF") return;
      if (open) { if (!pressed.target.closest?.("input, button")) pressed.stopImmediatePropagation(); return; }
      if (latest.current.gather) { stop(); if (!pressed.repeat && (code === "Enter" || code === "Space")) setGather(false); return; }
      const abroad = engine.current?.beyond?.away;
      if (abroad && code === "KeyM") { stop(); if (!pressed.repeat) engine.current.beyond.mute(); return; }
      if (code === "KeyL" && lightSwitch.current && !abroad) { stop(); if (!pressed.repeat) lightSwitch.current(); return; }
      if (code === "KeyB" && !pressed.target.closest?.("input") && !abroad) { stop(); if (!pressed.repeat) goBooth.current(); return; }
      if (code === "KeyC" && (flight.current || latest.current.watching) && !abroad) { stop(); if (pressed.repeat) return; asCursor(flight.current ? mouse.current?.state === "held" : !freed.current); if (freed.current) { mouse.current.rest(); latest.current.onWake(); } else mouse.current?.take(); return; }
      const kind = THROWS.findIndex(([key]) => key === code);
      if (kind >= 0) { stop(); if (!pressed.repeat || !kind) throwIt.current?.(kind); return; }
      if ((flight.current || engine.current?.gazing) && ["Space", "KeyK", "KeyM", "KeyN", "KeyP", "KeyL", "ArrowLeft", "ArrowRight"].includes(code) && !(flight.current && code === "Space")) engine.current?.call(2000);
      if (flight.current) { stop(); if (code === "Enter" && !pressed.repeat) land(latest.current.aimed); if (pressed.repeat || abroad) return; const { running: on, remote: keys } = latest.current; if (code === "KeyN") cutTo(latest.current.reelAt + (on ? 0 : 1)); else if (code === "KeyM") { if (on) keys.sound(); else if (rolling) changeSound(); } else if (code === "KeyK") playHere.current(); else if (code === "KeyP") { if (on) cutTo(latest.current.reelAt); else if (rolling) haltReel(); } else if (code === "ArrowLeft" || code === "ArrowRight") { const by = code === "ArrowLeft" ? -10 : 10; if (on) keys.skip(by); else if (rolling) seekReel(Math.max(0, reelTime.current + by)); } else if (code === "ArrowUp" || code === "ArrowDown") { if (on) louder.current(code); else if (rolling) slideVol.current(code === "ArrowUp" ? 10 : -10); } return; }
      if (["KeyW", "KeyA", "KeyS", "KeyD"].includes(code) && !latest.current.flat) { stop(); takeOff(); flight.current?.add(code); engine.current?.steer(...WINGS[code]); return; }
      const onButton = pressed.target instanceof HTMLElement && pressed.target.closest("button, input");
      if (at === "watch") {
        if (film === "poster" && (code === "Space" || code === "KeyK") && !onButton) { stop(); begin(); }
        if (latest.current.cutIn && code === "KeyP") { stop(); if (!pressed.repeat) haltReel(); return; }
        if ((film === "poster" || latest.current.cutIn) && rolling && code === "KeyM") { stop(); if (!pressed.repeat) changeSound(); }
        return;
      }
      if (code === "Enter" && !onButton) { stop(); if (at === "tour") take(chair); else sit(); return; }
      if (code === "KeyM") { stop(); if (rolling && !pressed.repeat) changeSound(); return; }
      if (code === "KeyN" && !latest.current.running) { stop(); if (!pressed.repeat) changeTape(latest.current.reelAt + 1); return; }
      if (rolling && !onButton && (code === "KeyK" || code === "Space")) { stop(); if (!pressed.repeat) haltReel(); return; }
      if (code === "Space" && film === "poster" && !onButton) { stop(); return; }
      if (at === "tour" && (code === "ArrowLeft" || code === "ArrowRight")) {
        stop();
        const index = ROOMS.findIndex((item) => item.id === here.id) + (code === "ArrowRight" ? 1 : -1);
        chooseRoom(ROOMS[(index + ROOMS.length) % ROOMS.length].id);
        return;
      }
      const move = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[code];
      if (move) { stop(); if (at === "tour") take(chair); else moveSeat(...move); }
    };
    window.addEventListener("keydown", press, true);
    return () => window.removeEventListener("keydown", press, true);
  }, [ready, back, begin, changeSound, changeTape, chooseRoom, cutTo, haltReel, land, moveSeat, seekReel, sit, take, takeOff]);

  /* What the pointer is on: a seat while you choose, the film while you watch. */

  const aim = useCallback((next) => setAimed((old) => (latest.current.gather ? null : same(old, next) ? old : next)), []);
  aimAt.current = aim;
  // What the dot in the middle is on while you fly: a seat, or the screen, which plays and pauses.
  dotAt.current = (x, y) => {
    const run = engine.current;
    const seat_ = run.booth ? null : run.pick(x, y);
    aim(seat_);
    if (root.current) root.current.dataset.dot = !seat_ && run.onScreen(x, y) ? "press" : "";
  };
  useEffect(() => {
    const run = engine.current;
    if (!ready || !run) return;
    run.glow(aimed);
    run.preview(aimed, pane.current);
  }, [ready, aimed]);
  const seatAt = useCallback((x, y) => {
    const { step: at, seat: mine } = latest.current;
    const hit = engine.current?.pick(x, y);
    return hit && !(at === "seats" && same(hit, mine)) && !isTaken(latest.current.people, latest.current.room.id, hit) ? hit : null;
  }, []);
  // Where a pointer is on the canvas, also when a phone shows the hall turned on its side.
  const spotOf = useCallback((pointer) => {
    const { left, top, right } = stage.current.getBoundingClientRect();
    return isTurned(stage.current) ? [pointer.clientY - top, right - pointer.clientX] : [pointer.clientX - left, pointer.clientY - top];
  }, [stage]);
  useEffect(() => {
    const node = stage.current;
    if (!ready || !node) return undefined;
    let next = 0;
    let quiet = 0;
    let spot = null;
    const free = (on) => { if (guard.current) guard.current.dataset.free = on ? "yes" : ""; };
    const point = () => {
      next = 0;
      const run = engine.current;
      if (!run || !spot || drag.current) return;
      // In the air a free cursor brings the bar up wherever it is.
      if (flight.current) { if (mouse.current?.state !== "held") { run.cursor = spot.target.closest?.(".af-room__guard") ? spotOf(spot) : false; if (grab.current) slideNow.current(); run.wake(); onWake(); } return; }
      const { step: at, flat: bare } = latest.current;
      const [x, y] = spotOf(spot);
      if (at !== "watch") {
        // The map says for itself which seat the pointer is on.
        if (spot.target.closest?.(".af-room__guard")) aim(seatAt(x, y));
        else if (!spot.target.closest?.(".af-seats")) aim(null);
        return;
      }
      // The controls sit at the foot of the window and wake up with the mouse.
      const inside = bare || Boolean(spot.target.closest?.(".af-overlay")) || run.onScreen(x, y);
      onWake();
      setEdge(y < 110);
      free(!inside);
      window.clearTimeout(quiet);
      quiet = window.setTimeout(() => { setEdge(false); free(false); }, 2600);
    };
    let last = "";
    const track = (pointer) => {
      // Safari reports a resting mouse again whenever the picture under it changes.
      const here = `${pointer.screenX}:${pointer.screenY}`;
      if (pointer.pointerType !== "mouse" || here === last) return;
      last = here; spot = pointer; next ||= requestAnimationFrame(point);
    };
    const gone = () => { spot = null; aim(null); setEdge(false); };
    node.addEventListener("pointermove", track);
    node.addEventListener("pointerleave", gone);
    return () => { node.removeEventListener("pointermove", track); node.removeEventListener("pointerleave", gone); cancelAnimationFrame(next); window.clearTimeout(quiet); };
  }, [ready, aim, onWake, seatAt, spotOf, stage]);

  /* Looking around. The view stays where you leave it. */

  const fingers = useRef(new Map());
  const zoomBy = useCallback((factor) => {
    if (flight.current) { engine.current?.zoom(factor); return; }
    if (latest.current.step === "tour") setFly((old) => between(0, 1, old - Math.log(factor) * 1.1));
    else setLean((old) => between(0.32, 1.5, old * factor));
  }, []);
  const turnBy = useCallback((yaw, pitch) => {
    const [side, up] = NECK[latest.current.step];
    look.current.yaw = between(-side, side, look.current.yaw + yaw);
    look.current.pitch = between(-up, up, look.current.pitch + pitch);
  }, []);
  // The finger and the phone together, never further than a neck goes.
  const gaze = useCallback((options) => {
    const { step: at } = latest.current;
    const [side, up] = NECK[at];
    const slack = at === "watch" ? SLACK : 0;
    const { current: held } = look;
    const { current: phone } = swing;
    phone.yaw = between(-side - slack - held.yaw, side + slack - held.yaw, phone.yaw);
    phone.pitch = between(-up - slack - held.pitch, up + slack - held.pitch, phone.pitch);
    const [yaw, pitch] = [between(-side, side, held.yaw + steady(phone.yaw, slack)), between(-up, up, held.pitch + steady(phone.pitch, slack))];
    engine.current?.look(yaw, pitch, options);
    return Math.hypot(yaw, pitch);
  }, []);
  useEffect(() => {
    if (!ready || !moving || flat) return undefined;
    return followPhone({
      isTurned: () => isTurned(stage.current),
      onTurn: (yaw, pitch) => {
        if (flight.current) { engine.current?.turn(yaw, pitch); return; }
        swing.current.yaw += yaw; swing.current.pitch += pitch;
        const off = gaze({ held: true });
        if (latest.current.step === "watch") setAway(off > 0.5);
      },
      onNothing: () => { setMoving(false); if (latest.current.feel.move) setMoveNote("This device has no motion sensor"); },
    });
  }, [flat, gaze, moving, ready, stage]);
  const changeMove = useCallback(async (on) => {
    setMoveNote("");
    if (!on) { setMoving(false); setFeel((old) => ({ ...old, move: false })); face(); return; }
    if (await askToMove()) { setMoving(true); setFeel((old) => ({ ...old, move: true })); } else setMoveNote("Safari said no. Close this tab and open it again to be asked once more");
  }, [face]);
  // Said yes before: an iPhone wants one tap before it shares its motion again.
  useEffect(() => {
    if (!ready || !phoneable) return undefined;
    let gone = false;
    const wanted = latest.current.feel.move;
    const first = () => { askToMove().then((yes) => { if (!gone && yes && latest.current.feel.move) setMoving(true); }); };
    mayMove().then((free) => {
      if (gone || wanted === false) return;
      if (free) { if (wanted || !calm) setMoving(true); } else if (wanted) window.addEventListener("click", first, { once: true, capture: true });
      else setAskFirst(true);
    });
    return () => { gone = true; window.removeEventListener("click", first, { capture: true }); };
  }, [calm, phoneable, ready]);
  /*
    The controls in the room itself. One press goes through here, wherever the key is:
    on the desk in the booth, or on the screen. The film's sound needs a real press, so
    everything happens at once and not after the key has come down.
  */
  const grab = useRef(null);
  const slideNow = useRef(() => {});
  const slideTo = (value) => {
    const held = grab.current;
    if (!held || value == null || value === held.last) return;
    held.value = value; held.last = value;
    engine.current?.hold(held, value);
    if (held.id === "dim") slideLights(Math.round(value * 100));
    if (held.id === "volume") slideVolume(Math.round(value * 100));
  };
  // With a cursor the knob is where the cursor is, with the mouse held it goes as far as your hand.
  slideNow.current = () => { const held = grab.current; if (held && !held.own && engine.current) slideTo(engine.current.along(held, ...held.spot)); };
  const dragNow = useRef(() => {});
  dragNow.current = (x, y) => {
    const held = grab.current;
    if (!held.own) return;
    held.far = (held.far || 0) + Math.abs(x) + Math.abs(y);
    letGoSoon.current();
    held.track ||= engine.current?.track(held);
    const [across, down] = held.track || [1, 0];
    // After a click only a move along the slider is meant for it. Anything else is you
    // looking around, and pushing on past its end is as well.
    if (held.stuck) {
      const long = Math.hypot(across, down) || 1;
      const [along, off] = [(x * across + y * down) / long, Math.abs(x * down - y * across) / long];
      held.off = Math.max(0, (held.off || 0) + off - Math.abs(along) * 0.8);
      held.past = (held.value >= 1 && along > 0) || (held.value <= 0 && along < 0) ? (held.past || 0) + Math.abs(along) : 0;
      if (held.off > 24 || held.past > 24) {
        // Nobody wants the last second of a film: that was the camera.
        if (held.id === "seek" && held.past > 24) held.value = held.clicked;
        letSlide(); turnHead.current(x, y); return;
      }
    }
    slideTo(between(0, 1, held.value + (x * across + y * down) / Math.max(900, across * across + down * down)));
  };
  // The trailer has a volume of its own. The film's only while the cinema sound carries it.
  const slideVolume = (level) => {
    if (latest.current.running) { changeFeel({ ...latest.current.feel, power: level }); return; }
    setFeel((old) => ({ ...old, volume: level }));
    if (level && !latest.current.sound && !refused.current) setSound(true);
  };
  const jump = (held) => { const long = running ? clock.duration : reelClock.duration; if (held.id === "seek" && long && held.sought !== held.value) { held.sought = held.value; if (running) remote.seek(held.value * long); else seekReel(held.value * long); } };
  const letSlide = () => {
    const held = grab.current;
    if (!held) return;
    window.clearTimeout(held.timer);
    grab.current = null;
    const run = engine.current;
    if (!run) return;
    run.holding = false;
    jump(held);
    run.hold(held, null);
    run.call(1800);
  };
  // Clicked and not dragged: the knob stays in your hand and follows the mouse, until you
  // click again or leave it alone for a moment. Nobody has to hold a trackpad down.
  const letGoSoon = useRef(() => {});
  letGoSoon.current = () => { const held = grab.current; if (!held?.stuck) return; window.clearTimeout(held.timer); held.timer = window.setTimeout(() => letSlideNow.current(), STUCK); };
  const letSlideNow = useRef(() => {});
  letSlideNow.current = letSlide;
  const byKeys = running && !boom && !touch() && remote.volume != null;
  const slideVol = useRef(() => {});
  slideVol.current = (by) => { if (apple) return; const level = between(0, 100, feel.volume + by); slideVolume(level); say(`Trailer volume ${level}%`); };
  // The first press only hands the keys over, so it says what the next one does.
  const louder = useRef(() => {});
  louder.current = () => { remote.louder(1600); say(remote.volume == null ? "Press it again for the volume" : `Volume ${remote.volume}%. Press ↑ or ↓ again`); };
  const heardAt = useRef(null);
  useEffect(() => {
    const was = heardAt.current;
    heardAt.current = remote.volume;
    if (running && was != null && remote.volume != null && was !== remote.volume) say(`Volume ${remote.volume}%`);
  }, [remote.volume]);
  const swapFull = () => { if (!onFull) return; if (mouse.current) mouse.current.missed = performance.now(); onFull(!full); };
  const pressIt = (hit) => {
    const run = engine.current;
    if (!hit || !run || hit.id === "screen") return false;
    if (hit.id === "sheet") return true;
    if (hit.far) { say("Come closer to press it"); return true; }
    run.press(hit);
    if (hit.where === "desk") { foley.current ||= createFoley(); foley.current.play("click", run.desk.spot(hit.id)); }
    // The film's player hears no volume from outside, only its own two keys. So a press here
    // hands it the keyboard, and the slider shows where it really is.
    if (hit.id === "volume" && byKeys) { remote.louder(60_000); say("Now press ↑ or ↓ on your keyboard"); return true; }
    if (!hit.works) { if (hit.id === "volume" && touch()) say("Use the volume buttons on your device"); return true; }
    const { id } = hit;
    const hop = (by) => (running ? remote.skip(by) : seekReel(Math.max(0, reelTime.current + by)));
    const show_ = {
      play: () => playHere.current(), back: () => hop(-10), ahead: () => hop(10), before: () => changeTape(reelAt - 1), next: () => changeTape(reelAt + 1), halt: () => (running ? cutTo(reelAt) : haltReel()),
      lights: () => lightSwitch.current?.(), booth: () => goBooth.current(), hall: () => goBooth.current(),
    }[id];
    const mine_ = { sound: () => (running ? remote.sound() : changeSound()), words: () => remote.words(), gear: () => remote.gear(), boom: () => changeBoom(!boom), full: swapFull, hall: () => goBooth.current() }[id];
    if (mine_) mine_();
    else if (!mayRun) say(host ? `${host.name} runs the film` : "The film starts by itself");
    else if (id.startsWith("reel:")) cutTo(Number(id.slice(5)));
    else if (id.startsWith("shape:")) onShape(id.slice(6));
    else show_?.();
    if (hit.where === "sheet") run.call(2600);
    return true;
  };
  const deskNow = useRef(() => {});
  const toured = useRef(false);
  deskNow.current = () => { if (toured.current) return; toured.current = true; say(touch() ? "Tap the keys, swipe to see the rest" : "Walk up to the desk, aim at a key and click"); };
  // The keys to fly with have been seen once you came down again.
  useEffect(() => { if (!flying) return undefined; return () => { try { localStorage.setItem("afilm-flown", "1"); } catch { /* private window */ } setNovice(false); }; }, [flying]);
  // Vidup's own player needs the cursor, and afterwards the flight goes on.
  useEffect(() => { if (!flight.current || touch()) return undefined; if (!tuning) return undefined; mouse.current?.rest(); return () => { if (flight.current) mouse.current?.take(); }; }, [tuning]);
  // A press on the cinema screen while you fly: start the film, or play and pause it.
  const pressScreen = () => playHere.current();
  const down = (pressed) => {
    if (pressed.pointerType === "mouse" && pressed.button !== 0) return;
    const run = engine.current;
    const own = pressed.pointerType === "mouse" && mouse.current?.state === "held";
    if (grab.current?.stuck) {
      const was = grab.current.id;
      letSlide();
      // A second click on the same slider only lets go. Anywhere else it counts at once.
      if (own && run?.under()?.id === was) { pressed.preventDefault(); return; }
    }
    // The controls had faded, so nobody aimed at one of them. This click only brings them back.
    if (own && roused.current === pressed.pointerId && !running && !run?.booth && !run?.beyond?.away) { pressed.preventDefault(); return; }
    // A key on the desk or the controls on the screen. Sliders follow you until you let go.
    if (run && (flight.current || run.gazing) && (!clear || own)) {
      const hit = run.under(...(own ? [] : spotOf(pressed)));
      const slides = hit && hit.works && !hit.far && SLIDERS.includes(hit.id) && (mayRun || hit.id === "volume") && !(hit.id === "volume" && byKeys);
      if (slides) { pressed.preventDefault(); if (!own) pressed.currentTarget.setPointerCapture?.(pressed.pointerId); grab.current = { ...hit, own, spot: own ? [] : spotOf(pressed), from: [pressed.clientX, pressed.clientY] }; run.holding = true; slideTo(hit.at); return; }
      if (pressed.pointerType === "mouse" && pressIt(hit)) { pressed.preventDefault(); return; }
    }
    if (own) {
      pressed.preventDefault();
      if (flight.current && latest.current.aimed) land(latest.current.aimed);
      else if (!run?.beyond?.away && run?.onScreen(size.width / 2, size.height / 2)) { if (flight.current) pressScreen(); else onPress(pressed); }
      return;
    }
    pressed.preventDefault();
    // The mouse got away. This click only takes it back.
    if (flight.current && pressed.pointerType === "mouse" && mouse.current?.wanted) { root.current?.focus({ preventScroll: true }); mouse.current.take(); }
    else pressed.currentTarget.setPointerCapture?.(pressed.pointerId);
    fingers.current.set(pressed.pointerId, { x: pressed.clientX, y: pressed.clientY });
    // A second finger starts a pinch and must not count as a press.
    drag.current = { id: pressed.pointerId, x: pressed.clientX, y: pressed.clientY, far: fingers.current.size > 1 ? 99 : 0, speedX: 0, speedY: 0, at: performance.now(), pinch: 0 };
    if (pressed.pointerType === "mouse") guard.current.dataset.drag = "yes";
  };
  const move = (pressed) => {
    const run = engine.current;
    if (grab.current && !grab.current.own) { const held = grab.current; held.far = Math.max(held.far || 0, Math.hypot(pressed.clientX - held.from[0], pressed.clientY - held.from[1])); held.spot = spotOf(pressed); letGoSoon.current(); slideNow.current(); return; }
    const held = drag.current;
    if (!held || !run || !fingers.current.has(pressed.pointerId)) return;
    stayPut();
    fingers.current.set(pressed.pointerId, { x: pressed.clientX, y: pressed.clientY });
    if (fingers.current.size === 2) {
      const [a, b] = [...fingers.current.values()];
      const apart = Math.hypot(a.x - b.x, a.y - b.y);
      if (held.pinch) zoomBy(held.pinch / apart);
      held.pinch = apart;
      held.far = 99;
      return;
    }
    if (pressed.pointerId !== held.id || flat) return;
    // A finger turns the view the way it slides, like a game does. A mouse drag pulls the hall along.
    const way = pressed.pointerType === "mouse" ? 1 : -1;
    const { dx, dy } = turnDrag(isTurned(stage.current), way * (pressed.clientX - held.x), way * (pressed.clientY - held.y));
    held.x = pressed.clientX; held.y = pressed.clientY;
    held.far += Math.hypot(dx, dy);
    if (held.far < 6) return;
    aim(null);
    const perPixel = (run.springs.lens.value * Math.PI) / 180 / size.height;
    if (flight.current) { run.turn(dx * perPixel * 1.5, dy * perPixel * 1.5); return; }
    const gone = Math.max(1, performance.now() - held.at);
    held.at = performance.now();
    held.speedX = held.speedX * 0.6 + ((dx * perPixel) / gone) * 0.4;
    held.speedY = held.speedY * 0.6 + ((dy * perPixel) / gone) * 0.4;
    turnBy(dx * perPixel, dy * perPixel);
    gaze({ held: true });
  };
  const up = (pressed) => {
    if (grab.current) {
      const held = grab.current;
      if (pressed.type !== "pointerup" || pressed.pointerType !== "mouse" || held.far > 6) { letSlide(); return; }
      held.stuck = true; held.clicked = held.value; jump(held); letGoSoon.current();
      return;
    }
    fingers.current.delete(pressed.pointerId);
    const held = drag.current;
    if (!held || pressed.pointerId !== held.id) return;
    letGo();
    const run = engine.current;
    if (roused.current === pressed.pointerId && held.far < 8) {
      // The tap that wakes the hall brings the film's controls with it.
      if (pressed.type === "pointerup" && pressed.pointerType !== "mouse" && running) { if (clear) setClear(false); if (flight.current) { if (!run?.booth) run?.call(5200); } else onWake(); }
      return;
    }
    // A tap brings the buttons back, and does nothing else.
    if (clear && held.far < 8 && pressed.type === "pointerup" && pressed.pointerType !== "mouse") { setClear(false); return; }
    if (flight.current) { if (held.far < 8 && pressed.type === "pointerup" && (pressed.pointerType !== "mouse" || mouse.current?.state === "loose" || (mouse.current?.state === "never" && !mouse.current.asking))) { const spot = spotOf(pressed); const key = run?.under(...spot); if (pressed.pointerType !== "mouse" && !clear) { if (pressIt(key)) return; if (key?.where === "screen") { if (run.sheet.shown && running) { run.called = 0; run.wake(); } else run.call(5200); return; } } const hit = !run?.booth && !run?.beyond?.away && run?.pick(...spot); if (hit) land(hit); else if (!run?.booth && !run?.beyond?.away && run?.onScreen(...spot)) pressScreen(); else if (mouse.current?.state === "loose") mouse.current.take(); } return; }
    if (held.far < 6) {
      if (pressed.type !== "pointerup" || !run) return;
      const [x, y] = spotOf(pressed);
      if (!seated) { const hit = seatAt(x, y); if (hit) take(hit); return; }
      // A mouse has to be on the film to pause it. A tap anywhere calls the controls.
      if (pressed.pointerType === "mouse" && !flat && !run.onScreen(x, y)) { if (watching) { asCursor(false); mouse.current?.take(); } return; }
      if (phase === "poster") begin(); else onPress(pressed);
      return;
    }
    if (!run || flat) return;
    const rest = performance.now() - held.at < 80 && !calm ? 190 : 0;
    turnBy(held.speedX * rest, held.speedY * rest);
    const off = gaze({ time: 0.32 });
    setAway(seated && off > 0.45);
    if (seated) restSoon();
    if (seated) window.setTimeout(onFocusFilm, 0);
  };
  useEffect(() => {
    const node = guard.current;
    const wheel = (turned) => { turned.preventDefault(); if (!latest.current.flat) zoomBy(Math.exp(between(-60, 60, turned.deltaY) * 0.0016)); };
    node.addEventListener("wheel", wheel, { passive: false });
    return () => node.removeEventListener("wheel", wheel);
  }, [zoomBy]);

  /* The premiere: this browser's own clock against the time in the link. */

  useEffect(() => {
    if (!premiere) return undefined;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [premiere]);
  useEffect(() => { if (seated && !begun.current && event.phase === "running" && !event.paused && phase === "poster") begin(); }, [begin, event.paused, event.phase, phase, seated]);
  // The code for a new showing is made before the press, the clipboard does not wait.
  useEffect(() => { if (panel === "premiere" && !party && !spare.current) newParty().then((made) => { spare.current = made; }).catch(() => {}); }, [panel, party]);
  const share = async (at) => {
    let code = party;
    if (!code) {
      const made = spare.current || await newParty();
      spare.current = null;
      keepHost(made);
      code = made.code;
    }
    const url = buildPremiereUrl(media, { room: room.id, row: seat.row, seat: seat.seat, at, party: code }, window.location.href);
    onPremiere({ at, room: room.id, row: seat.row, seat: seat.seat, party: code });
    window.history.replaceState(window.history.state, "", url);
    const title = `${details.title || media.title}, ${whenText(at)}`;
    try {
      if (navigator.share && touch()) { await navigator.share({ title, url }); return; }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Closing the share sheet is not an error.
    }
  };
  const cancelPremiere = () => {
    const url = new URL(window.location.href);
    ["room", "row", "at", "seat", "with"].forEach((name) => url.searchParams.delete(name));
    window.history.replaceState(window.history.state, "", url);
    onPremiere(null);
    setPanel("");
  };
  const behind = seated && !hosting && event.phase === "running" && !event.paused && (show ? phase !== "poster" && phase !== "loading" && phase !== "queued" && (!playing || Math.abs(event.elapsed - clock.time) > 12) : playing && Math.abs(event.elapsed - clock.time) > 30);

  /*
    Watching together. The room on the server hands out the seats and passes on
    who is here, where their heads turn and what the host does with the film.
  */
  const say = useCallback((text) => { setWord(text); window.clearTimeout(say.timer); say.timer = window.setTimeout(() => setWord(""), 3400); }, []);
  sayNow.current = say;
  // The others read what the host just did.
  const told = useRef(null);
  const hearOrders = useCallback((next) => {
    const old = told.current;
    told.current = next;
    setOrders(next);
    setNow(Date.now());
    const { hosting: own, host: boss } = latest.current;
    if (own || !boss || !next || !old) return;
    if (next.start && next.start !== old.start && next.start > Date.now()) say(`${boss.name} starts the film in ${countdownText(Math.round((next.start - Date.now()) / 1000))}`);
    else if (old.start && !next.start && !latest.current.running) say(`${boss.name} stopped the countdown`);
    else if (next.lights !== old.lights) say(`${boss.name} turned the lights ${(next.lights ?? 0) > 30 ? "up" : "down"}`);
    else if ((next.tape || 0) !== (old.tape || 0)) say(`${boss.name} picked another trailer`);
    else if (next.reel !== old.reel) say(`${boss.name} ${next.reel === 1 ? "started" : "paused"} the trailer`);
    else if (next.cut !== old.cut) say(`${boss.name} changed the screen`);
  }, [say]);
  useEffect(() => {
    if (!party || !ready) return undefined;
    sitting.current = { mode: "first", good: null, asked: "", followed: false };
    const live = new PartyLine(party, {
      onPeople: setPeople,
      onSeat: (person) => {
        sitting.current.good = { hall: person.hall, row: person.row, seat: person.seat };
        sitting.current.mode = "exact";
        sitting.current.asked = `${person.hall}:${person.row}:${person.seat}`;
        setPlace((old) => (old.room !== person.hall || (old.seat.row === person.row && old.seat.seat === person.seat) ? old : { room: old.room, seat: { row: person.row, seat: person.seat } }));
      },
      onTaken: () => {
        const { good } = sitting.current;
        say("That seat is taken");
        if (good && good.hall === latest.current.place.room) { sitting.current.asked = `${good.hall}:${good.row}:${good.seat}`; setPlace((old) => ({ ...old, seat: { row: good.row, seat: good.seat } })); }
      },
      onArrive: (person) => say(`${person.name} sat down`),
      onLeave: (person) => { if (person?.name) say(`${person.name} left`); },
      onHead: (id, yaw, pitch, at) => {
        const run = engine.current;
        if (!run) return;
        const there = run.beyond.friend(at, yaw);
        run.friends.fly(id, there.at, there);
        run.friends.turn(id, there.yaw, pitch);
        run.wake();
      },
      onToss: (id, yaw, pitch, at, kind) => {
        const run = engine.current;
        // What is thrown on the other side of the door is only seen there.
        if (!run || (at && isBehind(at) !== Boolean(run.beyond.away))) return;
        const there = run.beyond.friend(at, yaw);
        run.toss(id, there.at, there.yaw, pitch, kind);
        if (there.at) foley.current?.play("throw", there.at);
      },
      onShow: setShow,
      onHall: hearOrders,
      onSignal: (from, note) => {
        if (!note?.song) { voice.current?.signal(from, note); return; }
        // The song behind the door: whoever is further into it sets the time for both.
        const { beyond } = engine.current || {};
        const [mine, theirs] = [beyond?.heard, Number(note.song.at)];
        if (!beyond?.away) return;
        if (note.song.at != null && theirs >= 0 && theirs < 36_000) beyond.follow(theirs + 0.08);
        if (mine != null && (note.song.at == null || mine > theirs + 0.6)) live.signal(from, { song: { at: Number(mine.toFixed(2)) } });
      },
      onFull: () => say("This showing is full"),
    });
    const talk = new Voice(live, { onLevel: (id, level) => { engine.current?.friends.speak(id, level); if (level > 0.02) engine.current?.wake(); }, onMic: setMic });
    line.current = live; voice.current = talk;
    if (import.meta.env.DEV) window.afVoice = talk;
    // Browsers keep sound shut until a press.
    const nudge = () => { talk.nudge(); foley.current ||= createFoley(); };
    window.addEventListener("pointerdown", nudge, true);
    window.addEventListener("keydown", nudge, true);
    // Your own head, a few times a second while it moves.
    // While you fly, also where you are, so the others see you go.
    let told = [0, 0, null];
    let sung = null;
    let beat = 0;
    const heads = window.setInterval(() => {
      const run = engine.current;
      beat += 1;
      if (!run || !live.live()) return;
      // Behind the door: ask where the song is, say so once it starts, and now and then.
      const song_ = run.beyond.away ? (run.beyond.heard == null ? "ask" : "on") : "";
      if (song_ && (song_ !== sung || beat % 90 === 0)) for (const person of live.people.values()) if (!person.me && person.hall === latest.current.room.id) live.signal(person.id, { song: song_ === "on" ? { at: Number(run.beyond.heard.toFixed(2)) } : {} });
      sung = song_;
      if (flight.current) {
        const { position, rotation } = run.camera;
        const { at: spot, yaw } = run.beyond.said([position.x, position.y, position.z], Math.atan2(Math.sin(rotation.y), Math.cos(rotation.y)));
        const at = spot.map((value) => Number(value.toFixed(2)));
        const same = told[2] && Math.abs(yaw - told[0]) + Math.abs(rotation.x - told[1]) < 0.03 && Math.hypot(at[0] - told[2][0], at[1] - told[2][1], at[2] - told[2][2]) < 0.04;
        // Said again now and then, for somebody who has just come in.
        if (same && beat % 16) return;
        told = [yaw, rotation.x, at];
        live.head(Number(yaw.toFixed(2)), Number(rotation.x.toFixed(2)), at);
        return;
      }
      if (beat % 2 && !told[2]) return;
      const inSeat = latest.current.step !== "tour" && !latest.current.gather;
      const [yaw, pitch] = inSeat ? [run.springs.lookYaw.goal, run.springs.lookPitch.goal] : [0, 0];
      if (!told[2] && Math.abs(yaw - told[0]) + Math.abs(pitch - told[1]) < 0.03) return;
      told = [yaw, pitch, null];
      live.head(Number(yaw.toFixed(2)), Number(pitch.toFixed(2)));
    }, 130);
    return () => {
      window.removeEventListener("pointerdown", nudge, true);
      window.removeEventListener("keydown", nudge, true);
      window.clearInterval(heads);
      talk.close(); live.close();
      line.current = null; voice.current = null; sent.current = null;
      setPeople([]); setShow(null); setOrders(null); told.current = null; setMic(false); setGather(false);
    };
  }, [hearOrders, party, ready, say]);

  // Your seat. The first one is beside the host, after that the one you pick.
  useEffect(() => {
    const live = line.current;
    if (!live || !party || !ready) return undefined;
    const spot = `${place.room}:${place.seat.row}:${place.seat.seat}`;
    if (sitting.current.asked === spot) return undefined;
    const ask = () => {
      sitting.current.asked = spot;
      if (sitting.current.good && sitting.current.good.hall !== place.room) sitting.current.mode = "near";
      live.sit({
        hall: place.room, me: latest.current.me, key: hostKey(party),
        seats: () => {
          const { place: at, room: here_, hosting: own } = latest.current;
          const { mode } = sitting.current;
          if (mode === "exact") return [at.seat];
          // Beside the host. Before they are in, beside the seat the link names.
          const host = own ? null : [...live.people.values()].find((person) => person.host && person.hall === at.room) || (mode === "first" ? at.seat : null);
          if (host) return seatsNear(here_, host).filter((free) => free.row !== host.row || free.seat !== host.seat);
          return [at.seat, ...seatsNear(here_, at.seat)];
        },
      });
    };
    // Walking along a row with the arrow keys should not send every step.
    const soonAfter = window.setTimeout(ask, sitting.current.mode === "exact" ? 280 : 0);
    return () => window.clearTimeout(soonAfter);
  }, [party, ready, place]);
  // Friends go to the hall the host is in, also when the host picks another one.
  const hostHall = !hosting && host?.hall;
  useEffect(() => {
    if (!hostHall || sitting.current.followed === hostHall) return;
    if (sitting.current.followed && hostHall !== latest.current.place.room) say(`${latest.current.host?.name || "The host"} moved to ${roomById(hostHall).name}`);
    sitting.current.followed = hostHall;
    if (hostHall !== latest.current.place.room) chooseRoom(hostHall);
  }, [chooseRoom, hostHall, say]);
  // The host's screen is everybody's screen.
  const shapeAt = Math.max(0, CUTS.findIndex(({ id }) => id === shape));
  const sharing = Boolean(hosting && party && ready && people.length);
  useEffect(() => { if (sharing && (told.current?.cut || 0) !== shapeAt) line.current?.hall({ cut: shapeAt }); }, [shapeAt, sharing]);
  const ordered = !hosting && orders ? orders.cut : null;
  useEffect(() => { if (ordered != null && CUTS[ordered]) onShape(CUTS[ordered].id); }, [onShape, ordered, place.room]);
  // The trailer the host sees is the one everybody sees, to the second.
  const cued = useRef(-1);
  useEffect(() => {
    if (!sharing || !trailerOn || cued.current === reelAt || told.current?.reel === 2) return;
    cued.current = reelAt;
    line.current?.hall({ reel: 1, at: Math.round(reelTime.current * 10) / 10 });
  }, [reelAt, sharing, trailerOn]);

  useEffect(() => { keepMe(me); line.current?.dress(me, mic); }, [me, mic]);
  useEffect(() => { if (ready) engine.current?.crowd(people); }, [people, ready]);
  useEffect(() => {
    const my = people.find((person) => person.me);
    voice.current?.gather(here.map((person) => ({ id: person.id, mic: person.mic, ...seatPosition(room, person) })), my?.id || "");
  }, [here, people, room]);
  // Friends eat and look around all the time. While the film plays that costs less often.
  useEffect(() => { if (engine.current) { engine.current.lively = !people.length ? 0 : seated && playing && !away && !gather ? 80 : 30; engine.current.wake(); } }, [away, gather, people.length, playing, ready, seated]);
  // Ears follow the camera: voices come from their seats, the hall's sound from the screen.
  useEffect(() => {
    const run = engine.current;
    if (!run || !ready) return undefined;
    let last = 0;
    run.onEars = (at, yaw, pitch) => {
      if (!voice.current?.context && !cinema.current && !foley.current?.on) return;
      const now = performance.now();
      if (now - last < 50) return;
      last = now;
      voice.current?.listen(at, yaw, pitch);
      foley.current?.listen(at, yaw, pitch);
      if (voice.current?.context) run.friends.each((id, spot) => voice.current.move(id, spot));
      if (!cinema.current?.place) return;
      const far = Math.hypot(at.x, at.z) || 1;
      // The screen stands at the front wall, around x 0.
      const [toX, toZ] = [-at.x / far, -at.z / far];
      const [frontX, frontZ] = [-Math.sin(yaw), -Math.cos(yaw)];
      cinema.current.place({ turn: toX * -frontZ + toZ * frontX, behind: Math.max(0, -(toX * frontX + toZ * frontZ)), deep: between(0, 1, at.z / hallDepth(latest.current.room)) });
    };
    // What lands on a head, and on the floor.
    let lastWord = 0;
    run.onBonk = (head, thing) => {
      const { by, kind, vx } = thing;
      foley.current?.play(["pop", "splash", "slap"][kind], head);
      const live = line.current;
      if (head.me) run.kick((vx > 0 ? -1 : 1) * [0.35, 1.6, 2.6][kind], [0.2, 0.9, 1.5][kind]);
      const now = performance.now();
      if (!live || now - lastWord < 1500 || head.id === by) return;
      const name = (id) => live.people.get(id)?.name || "Somebody";
      if (head.id === live.you) { lastWord = now; say(`${name(by)} ${["got you with popcorn", "emptied a drink on you", "hit you with a slipper"][kind]}`); } else if (by === live.you) { lastWord = now; say(["You got", "You soaked", "Slipper to the head:"][kind] + ` ${name(head.id)}`); }
    };
    run.onLand = (thing) => foley.current?.play(thing.kind === 1 ? "splash" : "slap", thing);
    return () => { run.onEars = null; run.onBonk = null; run.onLand = null; };
  }, [ready, say]);

  // Everybody in one picture, from the front.
  const posed = useRef(false);
  useEffect(() => {
    const run = engine.current;
    if (!run || !ready) return;
    if (gather && here.length) {
      const { row, view: shot } = groupView(room, here, size.width / size.height);
      run.drifting = false;
      run.aim(shot, { time: posed.current ? 0.5 : 1.2 });
      run.seat({ row, seat: -9 });
      posed.current = true;
    } else if (posed.current) { posed.current = false; if (gather) setGather(false); else goTo(latest.current, { time: 1 }); }
  }, [gather, goTo, here, ready, room, size]);
  useEffect(() => { if (gather) { setPanel(""); setAimed(null); } }, [gather]);

  // The host's film is everybody's film: where it is, and whether it runs.
  useEffect(() => {
    const live = line.current;
    if (!hosting || !live || !people.length || paused.current?.others || ["poster", "loading", "queued", "stalled"].includes(phase)) return;
    const on = phase === "playing";
    const last = sent.current;
    if (last && last.playing === on && Math.abs(last.at + (on ? (Date.now() - last.when) / 1000 : 0) - clock.time) < 3) return;
    sent.current = { playing: on, at: clock.time, when: Date.now() };
    live.show(on, Math.round(clock.time * 10) / 10);
  }, [clock.time, hosting, people.length, phase]);
  /*
    Behind an exit door, once it is shut, the film waits for you: its frame takes no
    word from the page but its own end, so it is held here and opened again where
    you left it. Friends watch on, and then you come back to where they are.
  */
  hush.current = (on) => {
    const { phase: at, clock: here_, show: word, hosting: own, people: all } = latest.current;
    if (on) {
      if (!["playing", "stalled", "loading", "queued"].includes(at)) return;
      paused.current = { at: here_.time, since: Date.now(), others: all.length > 1 };
      onHold();
      return;
    }
    const was = paused.current;
    paused.current = null;
    if (!was || at !== "held") return;
    if (!own && word) { if (word.playing) { opened.current = Date.now(); onStart(showSpot(word) + lead.current); } return; }
    onStart(was.others ? was.at + (Date.now() - was.since) / 1000 + lead.current : was.at);
  };
  // A friend's film follows it, once for every word from the host.
  useEffect(() => {
    if (!show || hosting || paused.current || applied.current === show.stamp || !ready) return;
    if (phase === "poster") {
      // The host pressed play, so it plays for you too: into your seat, and on.
      if (!show.playing || busy.current) return;
      if (navigator.userActivation && !navigator.userActivation.hasBeenActive) { setKnock(true); return; }
      applied.current = show.stamp;
      setKnock(false);
      joinIn.current();
      return;
    }
    if (phase === "loading" || phase === "queued") return;
    applied.current = show.stamp;
    if (!show.playing) { if (phase === "playing" || phase === "stalled") onHold(); return; }
    if (phase === "playing" && Math.abs(showSpot(show) - clock.time) < APART) return;
    opened.current = Date.now();
    onStart(showSpot(show) + lead.current);
  }, [clock.time, hosting, knock, now, onHold, onStart, phase, ready, show]);
  const joinIn = useRef(() => {});
  joinIn.current = () => {
    setPanel(""); setAimed(null); setGather(false);
    if (!flight.current) {
      const from = latest.current.step;
      setStep("watch");
      pushStep(3);
      if (from === "tour") { engine.current?.sitDown(); goTo({ ...latest.current, step: "watch" }); }
    }
    begun.current = true;
    opened.current = Date.now();
    onStart(showSpot(latest.current.show) + lead.current);
  };
  // While the host is here, only the host plays, pauses and skips.
  const ruled = Boolean(party && !hosting && host && ready);
  useEffect(() => {
    if (!ruled) return undefined;
    onLed(() => {
      const { show: on, playing: runs, phase: at, host: boss } = latest.current;
      if (on?.playing && !runs && !["loading", "queued"].includes(at)) joinIn.current(); else say(`${boss?.name || "The host"} runs the film`);
    });
    return () => onLed(null);
  }, [ruled, onLed, say]);
  // One press anywhere is all a browser asks for before a film may be heard.
  useEffect(() => {
    if (!knock) return undefined;
    const enter = () => {
      const { show: on } = latest.current;
      setKnock(false);
      if (!on?.playing || latest.current.phase !== "poster") return;
      applied.current = on.stamp;
      joinIn.current();
    };
    window.addEventListener("pointerup", enter, { once: true, capture: true });
    window.addEventListener("keyup", enter, { once: true, capture: true });
    return () => { window.removeEventListener("pointerup", enter, { capture: true }); window.removeEventListener("keyup", enter, { capture: true }); };
  }, [knock]);
  // The host's countdown reaches zero: the host's film starts, and everybody's follows.
  const rung = useRef(0);
  useEffect(() => {
    const start = orders?.start || 0;
    if (!hosting || !start || show || phase !== "poster" || now < start || rung.current === start) return;
    rung.current = start;
    sit();
  }, [hosting, now, orders, phase, show, sit]);
  // The film starts, so the lights go down. Light you only wanted during a pause goes
  // with it, light you chose while the film was on comes back.
  const [rested, dimmed] = [useRef(true), useRef(0)];
  useEffect(() => {
    if (phase === "poster" || pausing) { rested.current = true; if (phase === "poster") dimmed.current = 0; return; }
    if (phase !== "playing" || (party && !hosting)) return;
    const set = party ? orders?.lights ?? 0 : feel.lights;
    if (!rested.current) { dimmed.current = set; return; }
    rested.current = false;
    if (set === dimmed.current && !(party && orders?.lights != null && !dimmed.current)) return;
    if (party) line.current?.hall({ lights: dimmed.current || null }); else setFeel((old) => ({ ...old, lights: dimmed.current }));
  }, [feel.lights, hosting, orders, party, pausing, phase]);
  // How long this browser really takes to open the film, for the next time.
  useEffect(() => {
    if (phase !== "playing" || !opened.current) return;
    lead.current = between(1, 9, lead.current * 0.4 + ((Date.now() - opened.current) / 1000) * 0.6);
    opened.current = 0;
  }, [phase]);
  const changeMic = useCallback(async () => {
    const talk = voice.current;
    if (!talk) return;
    if (!(await talk.talk(!latest.current.mic))) say("The microphone is blocked for this site");
  }, [say]);
  const dress = useCallback((next) => setMe((old) => ({ ...old, ...next })), []);
  // Something thrown the way you are looking. It works alone too, the film is running.
  const tossed = useRef([0, 0, 0]);
  const toss = useCallback((kind = 0) => {
    const run = engine.current;
    const live = line.current;
    const now = performance.now();
    if (!run || latest.current.flat || now - tossed.current[kind] < THROWS[kind][4]) return;
    tossed.current[kind] = now;
    foley.current ||= createFoley();
    const { position, rotation } = run.camera;
    const yaw = Math.atan2(Math.sin(rotation.y), Math.cos(rotation.y));
    const from = { x: position.x, y: position.y, z: position.z };
    foley.current.listen(from, yaw, rotation.x);
    run.toss(live?.you || "me", from, yaw, rotation.x, kind, true);
    window.setTimeout(() => foley.current?.play("throw", from), kind ? 300 : 0);
    if (!live?.you) return;
    // From behind a door it is told from there, see stadium/doors.js.
    const told = run.beyond.said([from.x, from.y, from.z], yaw);
    live.toss(Number(told.yaw.toFixed(2)), Number(rotation.x.toFixed(2)), told.at.map((value) => Number(value.toFixed(2))), kind);
  }, []);
  throwIt.current = toss;

  const changeFeel = useCallback((next) => {
    setFeel(next);
    cinema.current?.dial({ bass: next.bass / 100, power: next.power / 100 });
  }, []);

  const changeBoom = useCallback(async (on) => {
    setBoomNote("");
    // Said where you are looking, not only inside the panel.
    const note = (text) => { setBoomNote(text); say(text); };
    if (!CINEMA) { note("Only Chrome and Edge on a computer let a page reach the film's sound"); return; }
    if (!on) { cinema.current?.close(); cinema.current = null; setBoom(false); return; }
    const asked = performance.now();
    say("Choose Share in the browser's own window");
    try {
      cinema.current = await openCinema(latest.current.room.id, {
        // The film, or the trailer in its place, as it lies in the window right now.
        spot: () => (latest.current.running ? frame.current : slate.current)?.getBoundingClientRect(),
        dials: { bass: latest.current.feel.bass / 100, power: latest.current.feel.power / 100 },
        onLight: (picture) => engine.current?.picture(picture, { time: 0.16 }),
        onEnd: () => { cinema.current = null; setBoom(false); },
      });
      if (cinema.current) { setBoom(true); say("Cinema sound is on"); } else note("Shared without sound. Try again and switch on Also share tab audio");
    } catch (error) {
      if (import.meta.env.DEV) console.warn("cinema sound", error);
      const fast = performance.now() - asked < 350;
      note(error?.name === "NotAllowedError" ? (fast ? "Your browser blocks sharing this tab. Allow it in its settings, then try again" : "Press Cinema sound again and choose Share") : error?.name === "NotReadableError" ? "Your computer did not let the browser record this tab" : "Cinema sound could not start in this browser");
    }
  }, [say]);
  useEffect(() => { cinema.current?.sizeTo(room.id); }, [room.id]);

  const showTop = flying ? !touch() && !outside && !booth && grip === "loose" : !gazing && (!seated || controls || edge || away || gather || Boolean(panel));
  const focus = aimed || seat;
  const view = viewFrom(room, focus);
  const title = details.title || media.title;
  const top = (name, Icon, label) => <button type="button" className="af-room__icon" aria-label={label} title={label} aria-expanded={panel === name} onClick={() => setPanel((open) => (open === name ? "" : name))}><Icon {...icon} size={20} /></button>;
  const lit = Math.round(house * 100);
  const mayLight = !flat && (party ? sharing : true);
  const switchLights = () => {
    const next = lit > 30 ? 0 : LIT;
    if (party) line.current?.hall({ lights: next });
    else if (running) changeFeel({ ...latest.current.feel, lights: next });
    else setDim(lit > 30 ? 0 : LIT);
  };
  // The slider in the Hall panel. The host's goes to everyone, a few times a second at most.
  const slideLights = (value) => {
    if (!party) { if (running) changeFeel({ ...latest.current.feel, lights: value }); else setDim(value); return; }
    setOrders((old) => ({ ...old, lights: value }));
    window.clearTimeout(slid.current);
    slid.current = window.setTimeout(() => line.current?.hall({ lights: value }), 220);
  };
  lightSwitch.current = mayLight ? switchLights : null;
  const mayRun = !party || sharing;
  const playHere = useRef(() => {});
  playHere.current = () => {
    if (running || (cutIn && mayRun)) remote.toggle();
    else if (mayRun) begin();
    else say(host ? `${host.name} starts the film` : "The film starts by itself");
  };
  useEffect(() => { if (engine.current) { engine.current.reeling = playing || (trailerOn && !stopped); engine.current.wake(); } }, [playing, ready, stopped, trailerOn]);
  const names = useNames(flying && (showTrailer || running) ? trailers : NONE);
  const show3d = JSON.stringify({
    running, held: cutIn, keys: byKeys, full: onFull ? Boolean(full) : null, tap: touch(), playing: playing || phase === "queued" || phase === "loading", title, wait: phase === "queued" ? "One moment, that was a lot of skipping" : phase === "loading" ? "Loading" : "", may: mayRun, why: host ? `${host.name} runs the film` : "The film starts by itself", time: Math.floor((running ? clock.time : trailerOn ? reelClock.time : 0) || 0), duration: Math.floor((running ? clock.duration : trailerOn ? reelClock.duration : 0) || 0),
    volume: running ? (boom ? feel.power / 100 : byKeys ? remote.volume / 100 : null) : trailerOn && !apple ? feel.volume / 100 : null,
    audible: running ? Boolean(remote.audible) : Boolean(sound), captions: Boolean(captions), shape, lit: Math.round(lit), boom, mayBoom: Boolean(CINEMA) && !touch(), halted: stopped, reel: running ? -1 : reelAt,
    reels: showTrailer || (running && !calm) ? trailers.map(({ id }, index) => ({ name: names[index], picture: stillOf(id, "mqdefault") })) : [],
  });
  useEffect(() => { if (!engine.current) return; engine.current.bare = clear; if (flying || gazing) engine.current.tell(JSON.parse(show3d)); }, [clear, flying, gazing, ready, show3d]);
  const lamp = !party && mayLight && <button type="button" className="af-room__icon is-switch" aria-pressed={lit > 30} aria-label={lit > 30 ? "Lights down" : "Lights up"} title={`${lit > 30 ? "Lights down" : "Lights up"} (L)`} onClick={switchLights}><LampCeiling {...icon} size={20} /></button>;
  const picks = trailers.length > 0 && !calm && (!party || sharing);
  const reel = (trailerOn || picks) && <>
    {!party && trailerOn && <button type="button" className="af-room__icon" aria-label={stopped ? "Play the trailer" : "Pause the trailer"} title={`${stopped ? "Play" : "Pause"} the trailer (K)`} onClick={haltReel}>{stopped ? <Play {...icon} size={20} /> : <Pause {...icon} size={20} />}</button>}
    {trailerOn && <button type="button" className="af-room__icon" aria-pressed={sound} aria-label={sound ? "Mute the trailer" : "Trailer sound"} title={`${sound ? "Mute the trailer" : "Trailer sound"} (M)`} onClick={changeSound}>{sound ? <Volume2 {...icon} size={20} /> : <VolumeX {...icon} size={20} />}</button>}
    {picks && top("reel", ListVideo, "Trailers")}
    {touch() && !running && lamp}
  </>;
  const whole = onFull && <button type="button" className="af-room__icon" aria-pressed={Boolean(full)} aria-label={full ? "Leave full screen" : "Full screen"} title={`${full ? "Leave full screen" : "Full screen"} (F)`} onClick={swapFull}>{full ? <Minimize {...icon} size={20} /> : <Maximize {...icon} size={20} />}</button>;
  const veiled = <button type="button" className="af-room__icon" aria-label="Hide all buttons" onClick={() => setClear(true)}><EyeOff {...icon} size={20} /></button>;
  const news = soon ? (event.left && !gong ? `Premiere ${whenText(premiere.at, now)}` : host && !hosting ? `${host.name} starts the film` : "Start it whenever you like") : event.phase === "running" && phase === "poster" ? (event.paused ? "The host paused the film" : `The premiere is on, ${formatRuntime(event.elapsed)} in`) : "";
  const count = people.length;
  // Nothing that needs an answer stays hidden.
  useEffect(() => { if (knock || asking || gather) setClear(false); }, [asking, gather, knock]);
  // Nothing lies on the film while you watch it, see theatre.css. C brings the player's own bar.
  const plain = gazing || (watching && !free);
  useEffect(() => { const node = stage.current; if (!node || !cutIn) return undefined; node.dataset.cutin = "yes"; return () => { delete node.dataset.cutin; }; }, [cutIn, stage]);
  useEffect(() => {
    const node = stage.current;
    if (!node || !plain) return undefined;
    node.dataset.gaze = "yes";
    return () => { delete node.dataset.gaze; };
  }, [plain, stage]);
  // Not while there is something to read, to answer or to choose from.
  const paneled = useRef("");
  useEffect(() => { const was = paneled.current; paneled.current = panel; if (was && !panel && flight.current && !touch() && !tuning) mouse.current?.take(); }, [panel, tuning]);
  const settled = ready && !panel && !gather && !asking && !knock && !word && !gong && !tuning && !song.asking;
  const roused = useRef(null);
  useEffect(() => {
    const node = stage.current;
    if (!node || !settled) return undefined;
    let timer = 0;
    let at = [];
    // Picking a hall or a seat takes a little longer than watching.
    const still = (flying || watching) && !touch() ? STILL.mouse : STILL.else;
    const down = new Set();
    const rest = () => {
      const { side, ahead, up } = push.current;
      if (down.size || grab.current || side || ahead || up) { timer = window.setTimeout(rest, still); return; }
      node.dataset.idle = "yes";
      if (engine.current) { engine.current.idle = true; engine.current.wake(); }
    };
    const stir = (event) => {
      window.clearTimeout(timer);
      if (node.dataset.idle) {
        delete node.dataset.idle;
        if (engine.current) { engine.current.idle = false; engine.current.wake(); }
        // The tap that brings the buttons back presses nothing.
        if (event?.type === "pointerdown") roused.current = event.pointerId;
      }
      timer = window.setTimeout(rest, still);
    };
    const act = (event) => {
      if (event.type === "pointerdown") { roused.current = null; down.add(event.pointerId); }
      if (event.type === "pointerup" || event.type === "pointercancel") down.delete(event.pointerId);
      // A browser reports a move when only the page below the pointer changed.
      if (event.type === "pointermove") {
        const now = [event.screenX, event.screenY];
        const same_ = now[0] === at[0] && now[1] === at[1] && !event.movementX && !event.movementY;
        const first = !at.length;
        at = now;
        if (same_ || (first && !event.movementX && !event.movementY)) return;
      }
      stir(event);
    };
    const names = ["pointerdown", "pointermove", "pointerup", "pointercancel", "keydown", "wheel"];
    names.forEach((name) => window.addEventListener(name, act, { capture: true, passive: true }));
    stir();
    return () => { names.forEach((name) => window.removeEventListener(name, act, { capture: true })); stir(); window.clearTimeout(timer); };
  }, [flying, settled, stage, watching]);
  // The keys for it are told once.
  const [fresh, setFresh] = useState(() => { try { return !localStorage.getItem("afilm-looked"); } catch { return false; } });
  useEffect(() => { if (!gazing || !fresh) return undefined; const timer = window.setTimeout(() => { try { localStorage.setItem("afilm-looked", "1"); } catch { /* private window */ } setFresh(false); }, 9000); return () => window.clearTimeout(timer); }, [fresh, gazing]);
  useEffect(() => {
    const node = stage.current;
    if (!node) return undefined;
    if (clear) node.dataset.clear = "yes"; else delete node.dataset.clear;
    return () => { delete node.dataset.clear; };
  }, [clear, stage]);
  // Name tags over your friends while you fly. Behind the door they also point to whoever is out of sight.
  const tags = useRef(new Map());
  useEffect(() => {
    const run = engine.current;
    if (!run || !flying || !party) return undefined;
    run.onSeen = (view) => {
      const { width, height } = run.size;
      const m = multiply(view.projectionMatrix.elements, view.matrixWorldInverse.elements);
      for (const [id, node] of tags.current) {
        const friend = run.friends.find(id);
        if (!friend?.at || Boolean(friend.behind && friend.air) !== Boolean(run.beyond?.away)) { node.style.opacity = 0; continue; }
        const { x, y, z } = friend.at;
        const over = y + 0.42 * (friend.grown || 1);
        let [px, py, w] = [0, 1, 3].map((row) => m[row] * x + m[row + 4] * over + m[row + 8] * z + m[row + 12]);
        const side = Math.max(Math.abs(w), 0.01);
        px /= side; py /= side;
        const out = w < 0.05 || Math.abs(px) > 0.92 || Math.abs(py) > 0.84;
        if (out && !run.beyond?.away) { node.style.opacity = 0; continue; }
        if (out) { if (w < 0.05) py = -Math.abs(py) - 0.3; const far = Math.max(Math.abs(px) / 0.9, Math.abs(py) / 0.7, 0.001); px /= far; py /= far; }
        node.style.opacity = 1;
        node.dataset.out = out ? "yes" : "";
        node.style.transform = `translate(${((px * 0.5 + 0.5) * width).toFixed(1)}px, ${((0.5 - py * 0.5) * height).toFixed(1)}px) translate(-50%, ${out ? "-50%" : "-100%"})`;
      }
    };
    run.wake();
    return () => { run.onSeen = null; };
  }, [flying, party]);
  const canThrow = !flat && !gather && !panel && !(flying && booth) && !gazing && (flying ? touch() || grip === "loose" : step !== "tour");

  return (
    <>
      <div className="af-room" aria-hidden="true">
        <div className="af-room__pane"><div ref={slate} className="af-room__slate" data-dim={(seated && phase !== "poster" && !playing && !cutIn) || undefined} data-off={playing || undefined}>
          <Artwork src={artwork} type={media.mediaType} eager />
          {showTrailer && <Trailer trailer={trailers[reelAt]} sound={sound && !outside} volume={feel.volume} paused={stopped} asking={asking} film={shapeOfFilm} follow={!hosting && led && orders.since ? orders : null} time={reelTime} remote={reelSay} onTime={setReelClock} onLive={setTrailerOn} onStill={still} onHushed={hushed} onHeard={heard} onFail={failed} />}
        </div></div>
        {shining && <><div ref={rays} className="af-room__rays" /><div className="af-room__rays" /></>}
        {mirrored && !shining && <div ref={halo} className="af-room__halo" />}
        {polished && <div ref={gloss} className="af-room__gloss" />}
        <div ref={holder} />
        <div ref={guard} className={cn("af-room__guard", asking && "is-asking", (gazing || (flying && (grip === "held" || !grip))) && "is-flying", (flying ? grip && grip !== "held" : !seated) && "is-free", aimed && "is-seat")} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
      </div>
      <div ref={root} className={cn("af-room__ui", showTop && "is-awake")} data-step={step} data-outside={outside || undefined} role="region" aria-label={`${room.name}, ${title}`} tabIndex={-1}>
        <div className="af-room__top">
          {step === "tour" ? <span className="af-room__film"><TitleArt media={{ ...media, ...details, title }} as="span" /></span> : <button type="button" className="af-room__back" onClick={back} aria-label={seated ? "Stand up" : "All seats"}><ArrowLeft {...icon} /><span>{seated ? "Stand up" : "All seats"}</span></button>}
          {count > 0 && (
            <span className="af-room__party">
              <button type="button" className="af-room__here" aria-pressed={gather} title={gather ? "Back to your seat" : "See everybody"} onClick={() => setGather((on) => !on)}><Users {...icon} size={18} /><span aria-live="polite">{count}<em> here</em></span></button>
              <button type="button" className="af-room__icon" aria-pressed={mic} aria-label={mic ? "Mute your microphone" : "Talk to the hall"} title={mic ? "Your microphone is on" : "Talk to the hall"} onClick={changeMic}>{mic ? <Mic {...icon} size={20} /> : <MicOff {...icon} size={20} />}</button>
            </span>
          )}
          <div>
            {touch() ? (running || (cutIn && seated)) && picks && top("reel", ListVideo, "Trailers") : reel}
            {CINEMA && !touch() && <button type="button" className="af-room__sound" aria-pressed={boom} title={boom ? "Turn cinema sound off" : "Deep bass and big speakers, moving with you"} onClick={() => changeBoom(!boom)}><AudioLines {...icon} size={19} /><span>Cinema sound</span><b>{boom ? "On" : "Off"}</b></button>}
            {(running || !touch()) && lamp}
            {phoneable && !flat && !(seated && touch()) && <button type="button" className="af-room__icon is-switch" aria-pressed={moving} aria-label={`Look by moving the ${handheld()}`} onClick={() => changeMove(!moving)}><Vibrate {...icon} size={20} /></button>}
            {!flat && !(seated && touch()) && <button type="button" className="af-room__icon" onClick={takeOff} aria-label="Fly around" title="Fly around (W A S D)"><Move3d {...icon} size={20} /></button>}
            {(!seated || !touch() || !running || premiere) && top("premiere", CalendarClock, "Premiere")}
            {top("room", SlidersHorizontal, "Hall")}
            {/* On a phone the film's own bar has this one already. */}
            {!(touch() && (running || (cutIn && seated))) && whole}
            {!touch() && <button type="button" className="af-room__icon" onClick={() => { setPanel(""); setClear(true); }} aria-label="Hide everything" title="Hide everything (H)"><EyeOff {...icon} size={20} /></button>}
            <button type="button" className="af-room__icon" onClick={leave} aria-label="Leave the theatre" title="Leave the theatre"><X {...icon} size={21} /></button>
          </div>
        </div>
        {(showTop || (flying && gong) || event.left > 0) && !gather && !outside && !(flying && !gong) && (count > 0 || event.left > 0) && (
          <HostBar
            hosting={sharing} host={host} playing={sharing || !show ? playing : show.playing} running={running} trailer={trailers.length > 0 && !calm} halted={stopped} lights={lit} left={soon ? event.left : 0} counting={Boolean(gong)}
            onPlay={() => { if (phase === "poster") { if (flying) land(); sit(); } else if (playing) onHold(); else onStart(clock.time); }}
            onTrailer={haltReel} onLights={switchLights} onWait={(time) => line.current?.hall({ wait: time })}
          />
        )}
        {flying && party && people.filter((person) => !person.me && person.hall === room.id).map((person) => <span key={person.id} className="af-tag" ref={(node) => { if (node) tags.current.set(person.id, node); else tags.current.delete(person.id); }}><Head look={person.look} />{person.name}</span>)}
        {canThrow && (showTop || flying) && (
          <div className="af-room__tray" role="group" aria-label="Throw">
            {THROWS.map(([, key, label, Icon], kind) => <button key={key} type="button" aria-label={`Throw ${label.toLowerCase()}`} title={`${label} (${key})`} onClick={() => toss(kind)}><Icon {...icon} size={21} />{!touch() && <kbd>{key}</kbd>}</button>)}
          </div>
        )}
        {knock && <p className="af-room__knock" role="status"><Play {...icon} size={20} fill="currentColor" strokeWidth={0} />{touch() ? "Tap" : "Press"} to join {host?.name || "the film"}</p>}
        {behind && !gather && !panel && !flying && (
          <div className="af-room__call">
            <button type="button" onClick={() => { opened.current = Date.now(); onStart(event.elapsed + (show ? lead.current : 0)); }}>Join at {formatRuntime(event.elapsed)}</button>
          </div>
        )}
        {outside && touch() && <div className="af-room__reel"><button type="button" className="af-room__icon" aria-pressed={song.on} aria-label={song.on ? "Mute the music" : "Music"} onClick={() => engine.current?.beyond?.mute()}>{song.on ? <Volume2 {...icon} size={20} /> : <VolumeX {...icon} size={20} />}</button></div>}
        {flying && !outside && touch() && <div className="af-room__reel">{veiled}</div>}
        {(asking || (outside && song.asking)) && <p className="af-room__tip is-asking" role="status">Tap the screen to turn its sound on</p>}
        {panel === "room" && <RoomPanel led={!mayLight} lit={lit} onLights={slideLights} onClear={touch() ? () => { setPanel(""); setClear(true); } : null} onBooth={mayRun && !flat && !tv ? () => goBooth.current() : null} onFly={touch() && !flat ? () => { setPanel(""); takeOff(); } : null} move={phoneable ? moving : null} moveNote={moveNote} onMove={changeMove} touch={touch()} boom={boom} boomNote={boomNote} onBoom={changeBoom} feel={feel} onFeel={changeFeel} full={full} onFull={onFull && ((on) => { changeFeel({ ...feel, full: on }); onFull(on); })} onClose={back} />}
        {panel === "reel" && <ReelPanel trailers={trailers} at={running ? -1 : reelAt} onPick={cutTo} onClose={back} on={trailerOn} halted={stopped} onHalt={haltReel} clock={reelClock} onSeek={seekReel} volume={apple ? null : sound ? feel.volume : 0} onVolume={slideVolume} film={running} held={cutIn} onFilm={() => { setPanel(""); remote.toggle(); }} />}
        {panel === "premiere" && <PremierePanel premiere={premiere} room={room} row={seat.row} length={length} now={now} copied={copied} people={people} me={me} hosting={hosting} show={show} onMe={dress} onShare={share} onCancel={cancelPremiere} onClose={back} />}
        {word && <p className="af-room__word" role="status" key={word}>{word}</p>}
        {!seated && !flying && !gather && (
          <div className="af-room__foot">
            {touch() && !panel && reel && <div className="af-room__reel is-low">{reel}</div>}
            {step === "tour" ? (
              <div className="af-room__name" key={room.id}>
                <h2>{room.name}</h2>
                <p>{news || <><span>{moveNote || (touch() ? "Tap any seat to try it" : room.fitted ? "Screen cut for this film" : room.line)}</span><span className="af-room__size">{Math.round(screen.width)} × {Math.round(screen.height)} m, {seatsTotal(room)} seats</span></>}</p>
                <div className="af-room__rooms" role="group" aria-label="Halls">
                  {ROOMS.map(({ id }) => {
                    const item = hall(id);
                    const box = screenOf(item);
                    return <button key={item.id} type="button" aria-pressed={item.id === room.id} onClick={() => chooseRoom(item.id)}><i style={{ "--w": box.width, "--h": box.height }}>{item.own ? "Auto" : item.aspect}</i><span>{item.name}</span></button>;
                  })}
                </div>
              </div>
            ) : (
              <div className="af-room__name" key="seat">
                <h2 aria-live="polite">{seatName(seat)}</h2>
                <p><Price room={room} seat={seat} />{waiting ? news : `${viewFrom(room, seat).metres} m from the screen`}</p>
              </div>
            )}
            <div className="af-room__pick">
              <div className={cn("af-room__peek", aimed && "is-on")} aria-hidden="true">
                <canvas ref={pane} width={PANE.width} height={PANE.height} />
                <p><b>{seatName(focus)}</b><Price room={room} seat={focus} /></p>
                <p><span>{view.metres} m away</span><span>{view.degrees}° of your view</span></p>
              </div>
              <SeatMap room={room} seat={seat} aimed={aimed} friends={here} onSeat={take} onAim={aim} />
              {step === "tour"
                ? <button type="button" className="af-button is-primary" onClick={() => take(mine || room.best)}>{mine ? "My seat" : "Best seat"}</button>
                : <button type="button" className="af-button is-primary" onClick={sit}><Play {...icon} fill="currentColor" />{waiting ? "Wait here" : running ? "Sit down" : cutIn ? "Back to the film" : hosting && count > 1 ? "Start for everyone" : "Watch"}</button>}
            </div>
          </div>
        )}
        {step === "tour" && ready && !flying && !gather && !running && !touch() && <p className="af-room__hint">{tv ? "← → changes the hall, OK picks the seat" : "Pick a seat, or fly with W A S D"}</p>}
        {step === "tour" && ready && !flying && askFirst && !moving && feel.move == null && !moveNote && <button type="button" className="af-room__offer" onClick={() => changeMove(true)}><Vibrate {...icon} size={18} />Look by moving your {handheld()}</button>}
        {step === "tour" && ready && !flying && moving && <p className="af-room__offer is-said" key="said"><Vibrate {...icon} size={18} />Move your {handheld()} to look around</p>}
        {flying && touch() && <><Stick onMove={glide} onLift={lift} flat={booth} />{!outside && !booth && <p className="af-room__tip is-brief">Tap a seat to sit</p>}<button type="button" className="af-room__land" aria-label={outside ? "Back to the hall" : "Back to your seat"} onClick={() => land()}>{outside ? <ArrowLeft {...icon} size={22} /> : <Armchair {...icon} size={22} />}</button></>}
        {gazing && <><i className="af-room__dot" aria-hidden="true" />{fresh && <p className="af-room__keys" data-on><span>Move the mouse to look around</span><span><kbd>B</kbd>Booth, with every control</span><span><kbd>C</kbd>Player</span></p>}</>}
        {flying && !touch() && <>{!outside && grip === "held" && <i className="af-room__dot" aria-hidden="true" />}{grip === "never" && !song.asking && <p className={"af-room__tip is-brief"} role="status">{"Drag to look around"}</p>}{(outside || novice) && <p className="af-room__keys" key={outside ? "out" : grip} data-on={(outside || grip === "held") || undefined}><span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>Fly</span><span><kbd>Space</kbd>Up</span><span><kbd>Shift</kbd>Down</span>{outside && <span><kbd>M</kbd>{song.on ? "Mute" : "Sound"}</span>}<span><kbd>Esc</kbd>Back</span></p>}</>}
        {gather && <button type="button" className="af-room__return" onClick={() => setGather(false)}>Back to my seat</button>}
        {seated && !gather && phase === "poster" && !knock && (waiting || event.paused) && <p className="af-room__soon">{event.paused ? "The host paused the film" : party ? `${host?.name || "The host"} starts the film` : "The film starts by itself"}</p>}
      </div>
      {clear && <p className="af-room__cleared" role="status">{touch() ? "Tap to bring the buttons back" : "Press H to bring it all back"}</p>}
      <div ref={veil} className="af-room__veil" aria-hidden="true" />
    </>
  );
}

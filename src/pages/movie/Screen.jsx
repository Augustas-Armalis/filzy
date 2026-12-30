import { canFill, fill, useWholeScreen } from "@/pages/movie/theatre/wholeScreen";
import { tv } from "@/lib/tv";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { preconnect } from "react-dom";
import {
  Armchair, ArrowLeft, ArrowUp, Captions, CaptionsOff, Check, LoaderCircle, Maximize, Minimize, Pause, Play, RefreshCw, RotateCcw, RotateCw, ShieldCheck, SkipForward,
  Settings, SlidersHorizontal, Volume2, VolumeX, X,
} from "lucide-react";
import { buildPlayerUrl, formatRuntime, reloadWait, VIDUP_ORIGIN, VIDUP_PROGRESS_KEY } from "@/lib/movie";
import { backdropUrl, posterUrl } from "@/lib/movieCatalog";
import { CUTS, filledBy, SHAPES } from "@/pages/movie/theatre/shapes";
import { ShapeMenu } from "@/pages/movie/ShapeMenu";
import { heavyBlur as safari } from "@/pages/movie/motion";
import { useFilledScreen, usePinch, useTurnToFill, isAppleTouch } from "@/pages/movie/phoneScreen";
import { Artwork, icon, useWhole } from "@/pages/movie/parts";
import { countPlay, setWatching } from "@/lib/movieAnalytics";
import { filmShape } from "@/lib/movieStills";
import { cn } from "@/lib/cn";

/*
  How this player stays ad-free: Vidup opens its ad from a mousedown listener
  inside its own frame, and it ignores playback messages from the parent page.
  Its keyboard shortcuts are real, though. So a transparent layer keeps every
  click out of the frame, and the frame keeps keyboard focus: Space, M, F and
  the arrows reach Vidup directly and act at once. Buttons that Vidup has no
  way to receive (pause, seek, captions, mute) stop or reopen the frame at the
  current second. Vidup turns quick reloads away, so they are paced. A frame
  that is not allowed to autoplay with sound starts silent, which is our mute.
  Safari ignores that and has its own Auto-Play setting: unless it allows this
  site, films start silent and only M inside the frame turns the sound on.

  Vidup starts at 1080p until someone picks 2160p in its own menu, and keeps
  that choice for every film. The page cannot press it, so it leads you there.

  Pressing F makes Vidup's own frame full screen. Browsers then ignore clicks
  on everything else, except a modal dialog. So the overlay is a dialog that
  opens on top of the frame, and the next key or click moves full screen to
  the whole stage, where the guard and the shortcuts work as usual.

  The film waits behind its poster until someone presses play. Browsers only
  allow sound after a press, and the frame opened by that press inherits it.

  On iPhone and iPad every tap inside the frame opens another ad, and the ad
  eats the tap, so the guard matters most there. The price is sound: Safari
  only allows it after a tap inside the frame.

  The theatre (theatre/Theatre.jsx) is a 3D room drawn over this same frame. The
  frame never moves in the page, so the film plays on through every step.
*/
const SLOW_MS = 9000;
const RETRY_MS = 18_000;
const STALL_MS = 30_000;
const BUFFER_MS = 60_000;
const IDLE_MS = 2600;
const NEXT_SECONDS = 10;
const KEEP_KEY = "afilm-keep-vidup";
const SHAPE_KEY = "afilm-shape";
const QUALITY_KEY = "afilm-4k-set";
const AD_KEY = "afilm-ad-seen";
const AD_PAUSE = 3_600_000;

const stored = (key) => { try { return window.localStorage.getItem(key); } catch { return null; } };
const store = (key, value) => { try { window.localStorage.setItem(key, value); } catch { /* Storage is optional. */ } };

const appleTouch = isAppleTouch();
const touchOnly = window.matchMedia("(hover: none) and (pointer: coarse)").matches;
const adIsDue = () => Date.now() - (Number(stored(AD_KEY)) || 0) > AD_PAUSE;
// Safari starts films silent unless its Auto-Play setting allows this site. It
// never says which, so the first film that starts with sound tells us.
const SOUND_KEY = "afilm-safari-sound";
let soundAllowed = !safari || stored(SOUND_KEY) === "yes";
// Every time a Vidup frame was opened on this page, whichever film it was.
const loads = [];
let offered4k = false;
const fullscreenNode = () => document.fullscreenElement || document.webkitFullscreenElement || null;

export function Screen({ media, details, autoStart, resumeAt, next, covered, cinema, premiere, onCinema, onPremiere, onNext, onProgress }) {
  const [source, setSource] = useState(() => ({ startAt: resumeAt, captions: false, quiet: false, sequence: 0 }));
  const [phase, setPhase] = useState(autoStart ? "loading" : "poster");
  const [clock, setClock] = useState({ time: resumeAt, duration: 0 });
  const [audible, setAudible] = useState(true);
  const [volumeOff, setVolumeOff] = useState(false);
  const [volume, setVolume] = useState(null);
  const [guarded, setGuarded] = useState(() => stored(KEEP_KEY) !== "yes");
  const [adDue, setAdDue] = useState(adIsDue);
  const [chrome, setChrome] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [scrub, setScrub] = useState(null);
  const [notice, setNotice] = useState(resumeAt > 0 ? "resumed" : "");
  const [countdown, setCountdown] = useState(null);
  const [started, setStarted] = useState(false);
  const [slow, setSlow] = useState(false);
  const stand = useRef(null);
  const [shaping, setShaping] = useState(false);
  const choosing = useRef(false);
  useEffect(() => { choosing.current = shaping && window.matchMedia("(hover: hover)").matches; }, [shaping]);
  const [shape, setShape] = useState(() => (SHAPES.some(({ id }) => id === stored(SHAPE_KEY)) ? stored(SHAPE_KEY) : "original"));
  // The shape of the cinema screen. It lasts as long as your visit to that hall.
  const [cut, setCut] = useState("original");
  const [Theatre, setTheatre] = useState(null);
  // "tour", "seats" or "watch" inside the theatre, null on the page.
  const [step, setStep] = useState(null);
  const [film, setFilm] = useState(0);
  const stage = useRef(null);
  const { filled: immersive, fill: setImmersive, bars } = useFilledScreen(stage);
  const lastTap = useRef(0);
  const pressedAt = useRef({ x: 0, y: 0 });
  const frame = useRef(null);
  const overlay = useRef(null);
  const live = useRef({ time: resumeAt, duration: 0, phase });
  const idle = useRef(0);
  const clickTimer = useRef(0);
  const seekTimer = useRef(0);
  const pendingSeek = useRef(null);
  const lastSave = useRef(0);
  const announced = useRef(null);
  const firstSound = useRef(-1);
  const heard = useRef(-1);
  const filled = useRef(false);
  const leaving = useRef(0);
  const jammed = useRef(false);
  const tuned = useRef(false);
  const queue = useRef({ timer: 0, patch: {} });
  const retried = useRef(false);
  live.current.phase = phase;

  // Without a time Vidup returns to its own saved spot, so "from the start" is 1.
  const url = useMemo(() => buildPlayerUrl(media, {
    autoPlay: true, poster: false, chromecast: true, theme: "FFFFFF", startAt: source.startAt || (source.sequence ? 1 : 0), sub: source.captions ? "en" : "off",
  }), [media.id, media.mediaType, media.season, media.episode, source]);

  // Before the first frame, a Space press inside Vidup makes it mute itself and
  // start again. Until then the page answers the keys.
  const focusFrame = useCallback((force = false) => {
    // A remote speaks to the page, never to the frame.
    if (tv) return;
    // In the hall W A S D and throwing belong to the page, at any moment of the film.
    if (step && force !== true) return;
    if (appleTouch || covered || (step && step !== "watch" && force !== true) || (jammed.current && force !== true) || !frame.current || !["playing", "paused"].includes(live.current.phase)) return;
    frame.current.focus({ preventScroll: true });
  }, [covered, step]);

  // Vidup changes its volume with its own keys only. The hall lends them out for a moment.
  const lent = useRef(0);
  const lentTo = useRef(0);
  const takeBack = useCallback(() => {
    window.clearTimeout(lent.current);
    lent.current = 0; lentTo.current = 0;
    if (frame.current && document.activeElement === frame.current) { frame.current.blur(); window.focus(); }
  }, []);
  const lend = useCallback((time = 1600) => {
    if (tv || appleTouch) return;
    focusFrame(true);
    window.clearTimeout(lent.current);
    // A longer loan is never cut short by a shorter one.
    lentTo.current = Math.max(lentTo.current, Date.now() + time);
    lent.current = window.setTimeout(takeBack, lentTo.current - Date.now());
  }, [focusFrame, takeBack]);
  useEffect(() => {
    if (!step) return undefined;
    // The film's frame may take the keys by itself. In the hall it gives them back.
    const away = () => window.setTimeout(() => { if (!lent.current && !tuned.current) takeBack(); }, 0);
    takeBack();
    window.addEventListener("blur", away);
    return () => { window.removeEventListener("blur", away); window.clearTimeout(lent.current); lent.current = 0; };
  }, [step, takeBack]);

  const wake = useCallback(() => {
    setChrome(true);
    window.clearTimeout(idle.current);
    // While the mouse rests on a control, nothing goes away under it.
    const sleep = () => { if (choosing.current || stage.current?.querySelector(":is(.af-chrome, .af-room__top) :is(button, input):hover")) idle.current = window.setTimeout(sleep, IDLE_MS); else setChrome(false); };
    idle.current = window.setTimeout(sleep, IDLE_MS);
  }, []);
  // The mouse arrow goes away when the mouse has been still for a moment.
  const [still, setStill] = useState(false);
  const stillTimer = useRef(0);
  const pointed = useRef("");
  const stir = useCallback((event) => {
    // Safari sends a "move" whenever the page changes under a resting mouse.
    const spot = `${event.screenX}:${event.screenY}`;
    if (spot === pointed.current) return;
    pointed.current = spot;
    setStill(false); window.clearTimeout(stillTimer.current); stillTimer.current = window.setTimeout(() => setStill(true), 2600);
  }, []);
  useEffect(() => () => window.clearTimeout(stillTimer.current), []);
  useEffect(() => preconnect(VIDUP_ORIGIN), []);
  useEffect(() => { wake(); return () => { window.clearTimeout(idle.current); window.clearTimeout(clickTimer.current); window.clearTimeout(seekTimer.current); window.clearTimeout(queue.current.timer); }; }, [wake]);
  useEffect(() => { if (autoStart) loads.push(Date.now()); }, []);

  const open = useCallback((time, patch = {}) => {
    const startAt = Math.max(0, Math.floor(time));
    live.current.time = startAt;
    jammed.current = false;
    queue.current.patch = { ...queue.current.patch, ...patch };
    window.clearTimeout(queue.current.timer);
    setClock((current) => ({ ...current, time: startAt }));
    setCountdown(null);
    setStarted(false);
    const launch = () => {
      const change = queue.current.patch;
      queue.current.patch = {};
      loads.push(Date.now());
      setPhase("loading");
      setSource((current) => ({ ...current, ...change, startAt, sequence: current.sequence + 1 }));
    };
    const wait = reloadWait(loads, Date.now());
    if (!wait) { launch(); return; }
    setPhase("queued");
    queue.current.timer = window.setTimeout(launch, wait);
  }, []);

  const pause = useCallback(() => { window.clearTimeout(queue.current.timer); setPhase("held"); setNotice(""); }, []);
  // Somebody else runs the film: a press on play or a skip tells who, and changes nothing.
  const [led, setLed] = useState(null);
  const follow = useCallback((tell) => setLed(() => tell), []);
  const toggle = useCallback(() => {
    if (led) { led(); wake(); return; }
    if (["playing", "loading", "queued"].includes(live.current.phase)) pause();
    else open(live.current.time);
    wake();
  }, [led, open, pause, wake]);

  // Quick repeated skips add up and reopen the film once.
  const seek = useCallback((time) => {
    if (led) { led(); wake(); return; }
    const limit = live.current.duration ? live.current.duration - 5 : Number.POSITIVE_INFINITY;
    const target = Math.max(0, Math.min(limit, time));
    pendingSeek.current = target;
    setClock((current) => ({ ...current, time: target }));
    window.clearTimeout(seekTimer.current);
    seekTimer.current = window.setTimeout(() => { pendingSeek.current = null; open(target); }, 450);
    wake();
  }, [led, open, wake]);
  // Reopening the frame carries this press along, which is what allows sound.
  // Where Safari blocks that, and for a volume at zero, only the keys can help.
  const toggleSound = useCallback(() => {
    if (!soundAllowed || volumeOff || (safari && audible)) { setNotice("sound"); if (step) lend(6000); else focusFrame(true); return; }
    if (live.current.phase === "held") { setSource((current) => ({ ...current, quiet: audible })); setAudible(!audible); return; }
    open(live.current.time, { quiet: audible });
  }, [audible, focusFrame, lend, open, step, volumeOff]);
  const skip = useCallback((seconds) => seek((pendingSeek.current ?? live.current.time) + seconds), [seek]);

  const leaveFullscreen = useCallback(() => {
    // The frame and the stage can both be on the full screen stack.
    leaving.current = Date.now();
    return (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    if (immersive) { setImmersive(false); return; }
    if (fullscreenNode()) { await leaveFullscreen(); return; }
    const node = stage.current;
    const request = node.requestFullscreen || node.webkitRequestFullscreen;
    try {
      if (!request) throw new Error("unsupported");
      // Some embedded browsers never answer the request, so do not wait forever.
      await Promise.race([
        request.call(node, { navigationUI: "hide" }),
        new Promise((resolve, reject) => window.setTimeout(() => (fullscreenNode() ? resolve() : reject(new Error("no answer"))), 900)),
      ]);
      window.screen.orientation?.lock?.("landscape").catch(() => {});
    } catch {
      setImmersive(true);
    }
  }, [immersive, leaveFullscreen, setImmersive]);

  useEffect(() => {
    const cover = overlay.current;
    const lower = () => {
      if (cover?.open) cover.close();
    };
    const sync = () => {
      const node = fullscreenNode();
      if (node && Date.now() - leaving.current < 500) { leaveFullscreen(); return; }
      const inFrame = Boolean(node) && node === frame.current;
      // F inside Vidup while the stage is already full means "exit". Vidup's F
      // stops answering after that, so the page keeps the keys from here on.
      if (inFrame && filled.current) { jammed.current = true; frame.current.blur(); leaveFullscreen(); return; }
      // The theatre fills the screen as a whole, not only its film.
      if (inFrame && step) { stage.current.requestFullscreen({ navigationUI: "hide" }).catch(leaveFullscreen); return; }
      filled.current = node === stage.current;
      if (node) setImmersive(false);
      setFullscreen(filled.current || inFrame);
      if (inFrame && guarded) {
        if (!cover.open) cover.showModal();
        cover.focus();
        wake();
        return;
      }
      lower();
      focusFrame();
    };
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
    return () => { document.removeEventListener("fullscreenchange", sync); document.removeEventListener("webkitfullscreenchange", sync); };
  }, [focusFrame, guarded, leaveFullscreen, setImmersive, step, wake]);

  // Reopening the frame would end its full screen, so the first press on the
  // overlay hands full screen to the stage, which stays.
  const adoptFullscreen = useCallback(() => {
    if (fullscreenNode() !== frame.current || !frame.current) return;
    stage.current.requestFullscreen?.({ navigationUI: "hide" }).catch(() => {});
  }, []);

  const chooseShape = useCallback((id) => { setShape(id); store(SHAPE_KEY, id); wake(); }, [wake]);
  // Two quick taps or a pinch, like the phone's own video player.
  const zoom = useCallback((fill) => {
    if (source.captions) { setNotice("shape"); return; }
    setShaping(true);
    window.setTimeout(() => setShaping(false), 600);
    const next = fill ? "fill" : "original";
    setShape(next);
    store(SHAPE_KEY, next);
  }, [source.captions]);
  usePinch(stage, guarded && !step && (immersive || fullscreen), zoom);
  useTurnToFill({ ready: !covered && !step && !cinema && phase !== "poster", filled: immersive, fill: setImmersive });
  const chooseCut = useCallback((id) => { setCut(id); wake(); }, [wake]);
  useEffect(() => { if (!cinema) setCut("original"); }, [cinema]);

  // The theatre builds a screen in the film's own shape, so measure it early.
  useEffect(() => {
    if (!details.trailers?.length) return undefined;
    let wanted = true;
    const timer = window.setTimeout(() => filmShape(details.trailers.map(({ id }) => id)).then((ratio) => { if (wanted && ratio > 1.7) setFilm(ratio); }).catch(() => {}), 300);
    return () => { wanted = false; window.clearTimeout(timer); };
  }, [details.trailers]);

  useEffect(() => {
    if (!cinema || Theatre) return undefined;
    let wanted = true;
    import("@/pages/movie/theatre/Theatre").then((module) => { if (wanted) setTheatre(() => module.Theatre); }).catch(() => { if (wanted) { onCinema(false); setNotice("room"); } });
    return () => { wanted = false; };
  }, [cinema, Theatre, onCinema]);
  // The room needs the guard, or a press on the screen would open Vidup's ad.
  useEffect(() => { if (cinema) setGuarded(true); }, [cinema]);
  useEffect(() => {
    document.documentElement.classList.toggle("af-cinema", Boolean(step));
    return () => document.documentElement.classList.remove("af-cinema");
  }, [step]);
  useWholeScreen({ stage, on: cinema, inside: Boolean(step), full: fullscreen, leave: leaveFullscreen });
  const closeTheatre = useCallback(() => { setStep(null); setImmersive(false); onCinema(false); }, [onCinema, setImmersive]);
  const failTheatre = useCallback(() => { closeTheatre(); setNotice("room"); }, [closeTheatre]);
  const startFilm = useCallback((time) => { open(time); wake(); }, [open, wake]);

  const switchControls = useCallback((ours) => {
    // In the hall Vidup's player opens flat in front of it, and you never lose your seat.
    tuned.current = !ours && Boolean(step);
    if (ours && !step) store(KEEP_KEY, "no");
    setNotice("");
    setGuarded(ours);
    if (ours) { wake(); window.setTimeout(step ? takeBack : focusFrame, 0); }
  }, [focusFrame, step, takeBack, wake]);
  // Standing up, or going back a page, ends it as well.
  useEffect(() => { if (step !== "watch" && tuned.current) { tuned.current = false; setGuarded(true); } }, [step]);
  // The new quality applies from the next time the film is opened.
  const finishSetup = useCallback(() => {
    store(QUALITY_KEY, "yes");
    switchControls(true);
    open(live.current.time);
  }, [open, switchControls]);

  // Vidup's ad takes the viewer to a new tab once an hour. After that the
  // reminder has nothing left to say.
  useEffect(() => {
    if (guarded || !adDue) return undefined;
    const away = () => { if (document.hidden && !appleTouch) { store(AD_KEY, String(Date.now())); setAdDue(false); } };
    document.addEventListener("visibilitychange", away);
    return () => document.removeEventListener("visibilitychange", away);
  }, [adDue, guarded]);

  useEffect(() => {
    const receive = ({ origin, data, source: sender }) => {
      if (origin !== VIDUP_ORIGIN || !data || !frame.current || sender !== frame.current.contentWindow) return;
      if (data.type === "MEDIA_DATA") {
        try { window.localStorage.setItem(VIDUP_PROGRESS_KEY, JSON.stringify(data.data)); } catch { /* Storage is optional. */ }
        return;
      }
      if (data.type !== "PLAYER_EVENT" || !data.data) return;
      const { event } = data.data;
      const time = Math.max(0, Number(data.data.currentTime) || 0);
      const duration = Math.max(0, Number(data.data.duration) || 0);
      const playing = Boolean(data.data.playing);
      // Vidup reports this flag inverted: true means the sound is on.
      // Its volume key stops just above zero, unheard but not muted, and stays so
      // for the next film.
      const silent = Number(data.data.volume ?? 1) < 0.02;
      const soundOn = Boolean(data.data.muted) && !silent;
      setVolumeOff(silent);
      if (Number.isFinite(data.data.volume)) setVolume(Math.round(data.data.volume * 100));
      // Before the first frame it always claims to have sound.
      if (soundOn && playing && event === "timeupdate") heard.current = source.sequence;
      if (safari && event === "timeupdate" && playing && firstSound.current !== source.sequence) {
        firstSound.current = source.sequence;
        soundAllowed = Boolean(data.data.muted);
        store(SOUND_KEY, soundAllowed ? "yes" : "no");
      }
      live.current.time = time;
      if (duration) live.current.duration = duration;
      if (announced.current !== null && announced.current !== `${soundOn}${data.data.volume}`) { wake(); if (lent.current) lend(); }
      announced.current = `${soundOn}${data.data.volume}`;
      setAudible(soundOn);
      if (pendingSeek.current == null) setClock({ time, duration: live.current.duration });
      if (event === "ended") {
        setPhase("ended");
        if (next) setCountdown(NEXT_SECONDS);
      } else if (event === "play") {
        setStarted(true);
        retried.current = false;
        setPhase((current) => (current === "paused" ? "playing" : current));
      } else if (event === "timeupdate" || event === "seeked" || event === "pause") {
        setPhase(playing ? "playing" : "paused");
      }
      const now = Date.now();
      if (event === "timeupdate" && playing && time) countPlay({ ...media, title: details.title || media.title });
      if (duration && time && (event !== "timeupdate" || now - lastSave.current > 4000)) {
        lastSave.current = now;
        onProgress({ watched: event === "ended" ? duration : time, duration });
      }
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [details.title, lend, media, next, onProgress, source.sequence, wake]);

  useEffect(() => {
    setSlow(false);
    if (phase !== "loading") return undefined;
    const slowTimer = window.setTimeout(() => setSlow(true), SLOW_MS);
    const stallTimer = window.setTimeout(() => setPhase("stalled"), started ? BUFFER_MS : STALL_MS);
    const retryTimer = started || retried.current ? 0 : window.setTimeout(() => { retried.current = true; open(live.current.time); }, RETRY_MS);
    return () => { window.clearTimeout(slowTimer); window.clearTimeout(stallTimer); window.clearTimeout(retryTimer); };
  }, [open, phase, source.sequence, started]);
  useEffect(() => { if (phase === "playing" || phase === "paused") focusFrame(); }, [focusFrame, phase]);
  useEffect(() => {
    if (!notice || phase === "loading" || phase === "poster" || (notice === "sound" && !audible && heard.current !== source.sequence)) return undefined;
    const timer = window.setTimeout(() => setNotice(""), notice === "shape" ? 1800 : notice === "resumed" || notice === "quality" || appleTouch ? 9000 : 5000);
    return () => window.clearTimeout(timer);
  }, [audible, notice, phase === "loading" || phase === "poster", source.sequence]);
  // If the browser still started it silent, say how to fix that once.
  useEffect(() => {
    if (phase !== "playing" || !guarded || source.quiet) return;
    if (!audible) { if (heard.current !== source.sequence) setNotice("sound"); return; }
    if (touchOnly || offered4k || stored(QUALITY_KEY)) return;
    offered4k = true;
    setNotice((current) => current || "quality");
  }, [phase === "playing", audible, guarded, source.quiet]);
  useEffect(() => {
    if (countdown == null) return undefined;
    if (countdown <= 0) { onNext(); return undefined; }
    const timer = window.setTimeout(() => setCountdown((value) => (value == null ? null : value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [countdown, onNext]);

  // Keys pressed while the page, not the film, has focus.
  useEffect(() => {
    if (covered) return undefined;
    const press = (event) => {
      if (event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      const control = event.target instanceof HTMLElement && event.target.closest("input, textarea, select, button, a, [contenteditable='true']");
      if (event.code === "Escape" && immersive) { event.preventDefault(); setImmersive(false); return; }
      if (control && (event.code === "Space" || event.target.closest("input, textarea, select"))) return;
      if (event.code !== "KeyF" && event.code !== "Escape") adoptFullscreen();
      if (live.current.phase === "poster" && !["Space", "KeyK", "KeyF"].includes(event.code)) return;
      const action = {
        Space: toggle, KeyK: toggle, KeyF: toggleFullscreen, KeyC: () => open(live.current.time, { captions: !source.captions }),
        ArrowLeft: () => skip(-10), ArrowRight: () => skip(10), KeyM: toggleSound,
        // The first press hands the keys over, the next ones turn the volume.
        ...(step ? { ArrowUp: () => lend(), ArrowDown: () => lend() } : null),
      }[event.code];
      if (!action) return;
      event.preventDefault();
      action();
    };
    // A click on empty page space takes focus from the film, so hand it back.
    const release = (event) => {
      if (event.target instanceof HTMLElement && !event.target.closest("input, textarea, select, button, a, iframe, [role='dialog']")) window.setTimeout(focusFrame, 0);
    };
    window.addEventListener("keydown", press);
    window.addEventListener("pointerup", release);
    return () => { window.removeEventListener("keydown", press); window.removeEventListener("pointerup", release); };
  }, [adoptFullscreen, covered, focusFrame, immersive, lend, open, skip, source.captions, step, toggle, toggleFullscreen, toggleSound]);

  // For the live count: which film is on, not who watches it.
  useEffect(() => {
    setWatching(phase === "poster" ? null : { ...media, title: details.title || media.title }, phase === "playing");
  }, [details.title, media.id, phase === "poster", phase === "playing"]);
  useEffect(() => () => setWatching(null), []);

  const act = (action) => (event) => { event.stopPropagation(); action(); wake(); if (event.detail > 0) window.setTimeout(focusFrame, 0); };
  // "tapped" comes from the theatre, which has already told a tap from a swipe.
  const pressSurface = (event, tapped = false) => {
    if (waiting) { toggle(); return; }
    if (event.pointerType === "touch" || event.pointerType === "pen") {
      // A swipe or a pinch is not a tap.
      if (!tapped && event.type === "pointerup" && Math.hypot(event.clientX - pressedAt.current.x, event.clientY - pressedAt.current.y) > 14) return;
      if (chrome) setChrome(false); else wake();
      const quick = Date.now() - lastTap.current < 300;
      lastTap.current = quick ? 0 : Date.now();
      if (quick && !step && (immersive || fullscreen)) zoom(shape !== "fill");
      focusFrame();
      return;
    }
    if (clickTimer.current) {
      window.clearTimeout(clickTimer.current);
      clickTimer.current = 0;
      toggleFullscreen();
      return;
    }
    clickTimer.current = window.setTimeout(() => { clickTimer.current = 0; toggle(); }, 230);
  };

  const waiting = phase === "poster";
  const wide = backdropUrl(details.background);
  const wideReady = useWhole(wide);
  const resting = waiting || phase === "held" || phase === "paused" || phase === "ended";
  const visible = chrome || phase !== "playing" || scrub != null;
  const shownTime = scrub ?? clock.time;
  const ratio = clock.duration ? Math.min(1, shownTime / clock.duration) : 0;
  const FullscreenIcon = fullscreen || immersive ? Minimize : Maximize;
  // In the theatre the hall gives the film its shape.
  const shaped = guarded && !source.captions && !step ? shape : "original";
  const cutRatio = SHAPES.find(({ id }) => id === shaped)?.ratio || 0;
  const heading = media.mediaType === "tv" ? `S${media.season || 1} E${media.episode || 1}` : "";

  return (
    <div className="af-theatre">
      <div
        ref={stage}
        className={cn("af-stage", guarded && !source.captions && "is-cropped", source.captions && "has-captions", immersive && "is-immersive", bars && "has-bars", film > 0 && "has-ratio", step && "is-cinema", !guarded && "is-open", shaping && "is-shaping", visible && "has-chrome", still && guarded && !visible && ["playing", "loading", "queued"].includes(phase) && "is-idle")}
        style={film || cutRatio ? { ...(film && { "--film": (shaped === "original" ? film : filledBy(film)).toFixed(3) }), ...(cutRatio && { "--ratio": cutRatio }) } : undefined}
        data-phase={phase}
        data-shape={shaped}
        data-ratio={cutRatio || undefined}
        data-step={step || undefined}
        onPointerMove={(event) => { if (event.pointerType !== "mouse") return; stir(event); if (!step) wake(); }}
        onPointerLeave={(event) => { if (event.pointerType === "mouse" && phase === "playing") setChrome(false); }}
      >
        {phase !== "held" && phase !== "queued" && !waiting && (
          <div className="af-stage__film" key={source.sequence}><iframe
            ref={frame}
            src={url}
            title={`${details.title || media.title} player`}
            allow={`${source.quiet ? "" : "autoplay; "}fullscreen; picture-in-picture; encrypted-media; screen-wake-lock`}
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          /></div>
        )}
        {cinema && Theatre && (
          <Theatre
            remote={{ toggle, skip, seek, louder: (time) => lend(time), quiet: () => { if (lent.current) takeBack(); }, volume: volume == null ? null : audible ? volume : 0, sound: toggleSound, audible, words: () => open(live.current.time, { captions: !source.captions }), gear: () => switchControls(false) }} stage={stage} frame={frame} media={media} details={details} phase={phase} clock={clock} tuning={Boolean(step) && !guarded} onTuned={() => switchControls(true)} shape={cut} shaping={shaping} onShape={setCut} captions={source.captions} controls={visible} resumeAt={resumeAt}
            stand={stand} premiere={premiere} onPremiere={onPremiere} onStep={setStep} onWake={wake} onPress={(event) => pressSurface(event, true)} onStart={startFilm} onHold={pause} onLed={follow} onFocusFilm={focusFrame} onClose={closeTheatre} onFail={failTheatre} full={fullscreen} onFull={canFill() ? (on) => { if (on) fill(stage.current).catch(() => {}); else if (fullscreenNode()) leaveFullscreen(); } : null}
          />
        )}
        {step && !guarded && (
          <div className="af-tune" role="group" aria-label="The original player">
            <span>{touchOnly ? "Taps here can open an ad" : adDue ? "Your first click opens one ad tab, close it" : "Quality, sound and servers are behind the gear"}</span>
            <button type="button" className="af-button is-primary" onClick={() => switchControls(true)}><ArrowLeft {...icon} />Back to the hall</button>
          </div>
        )}
        <dialog ref={overlay} className="af-overlay" role="presentation" tabIndex={-1} onPointerDown={adoptFullscreen}>
        {(guarded || waiting) && <div className="af-stage__guard" onPointerDown={(event) => { pressedAt.current = { x: event.clientX, y: event.clientY }; }} onPointerUp={pressSurface} />}
        {(guarded || waiting || phase === "stalled") && phase !== "playing" && (
          <div className={cn("af-stage__cover", waiting && "is-poster")} style={{ backgroundImage: [wideReady && wide, posterUrl(details.image || media.image, "small")].filter(Boolean).map((url) => `url("${url}")`).join(", ") || undefined }}>
            <Artwork src={details.background || details.image} type={media.mediaType} eager />
            {(phase === "loading" || phase === "queued") && <div className="af-stage__rest" role="status"><LoaderCircle size={40} strokeWidth={1.5} className="af-spin" aria-label="Loading" />{phase === "queued" ? <span>One moment, that was a lot of skipping</span> : slow && <span>{started ? "Buffering" : "The server is slow today. Still trying."}</span>}</div>}
            {waiting && (
              <div className="af-stage__poster">
                <button type="button" className="af-stage__play" onClick={act(toggle)} aria-label={`Play ${details.title || media.title}`}><Play size={34} fill="currentColor" strokeWidth={0} aria-hidden="true" /></button>
                {(heading || resumeAt > 0) && <span>{[heading, resumeAt > 0 && `Resume at ${formatRuntime(resumeAt)}`].filter(Boolean).join(" · ")}</span>}
              </div>
            )}
            {resting && !waiting && countdown == null && (
              <div className="af-stage__rest">
                <button type="button" className="af-stage__play" onClick={act(() => (phase === "ended" ? open(0) : open(live.current.time)))} aria-label={phase === "ended" ? "Play again" : "Resume"}>{phase === "ended" ? <RotateCcw size={34} strokeWidth={1.75} aria-hidden="true" /> : <Play size={34} fill="currentColor" strokeWidth={0} aria-hidden="true" />}</button>
              </div>
            )}
            {countdown != null && next && (
              <div className="af-stage__rest">
                <p className="af-stage__next">{next.title}</p>
                <span>Next episode in {countdown}</span>
                <div className="af-stage__choices"><button type="button" className="af-button is-primary" onClick={act(onNext)}><SkipForward {...icon} />Play now</button><button type="button" className="af-button" onClick={act(() => setCountdown(null))}>Stay here</button></div>
              </div>
            )}
            {phase === "stalled" && (
              <div className="af-stage__rest">
                <p className="af-stage__next">This one isn't loading</p>
                <span>It may not be out yet, or the server is busy.</span>
                <div className="af-stage__choices"><button type="button" className="af-button is-primary" onClick={act(() => open(live.current.time))}><RefreshCw {...icon} />Try again</button><button type="button" className="af-button" onClick={act(() => { switchControls(false); setPhase("playing"); })}><SlidersHorizontal {...icon} />Change server</button></div>
              </div>
            )}
          </div>
        )}
        {guarded && !waiting && phase !== "stalled" && countdown == null && (
          <div className="af-chrome">
            <div className="af-chrome__seek">
              <input
                type="range" min="0" max={Math.max(1, Math.floor(clock.duration))} step="1" value={Math.floor(shownTime)} disabled={!clock.duration || Boolean(led)}
                style={{ "--ratio": ratio }} aria-label="Position" aria-valuetext={`${formatRuntime(shownTime)} of ${formatRuntime(clock.duration)}`}
                onChange={(event) => { setScrub(Number(event.target.value)); wake(); }}
                onPointerUp={(event) => { seek(Number(event.currentTarget.value)); setScrub(null); }}
                onKeyUp={(event) => { if (scrub != null) { seek(Number(event.currentTarget.value)); setScrub(null); } }}
              />
              {scrub != null && <output style={{ "--ratio": ratio }}>{formatRuntime(scrub)}</output>}
            </div>
            <div className="af-chrome__row">
              {!led && <>
                <button type="button" onClick={act(toggle)} aria-label={resting ? "Play" : "Pause"} data-tip={resting ? "Play (Space)" : "Pause (Space)"}>{resting ? <Play size={22} fill="currentColor" strokeWidth={0} aria-hidden="true" /> : <Pause size={22} fill="currentColor" strokeWidth={0} aria-hidden="true" />}</button>
                <button type="button" onClick={act(() => skip(-10))} aria-label="Back 10 seconds" data-tip="Back 10 seconds (←)"><RotateCcw {...icon} size={20} /><small>10</small></button>
                <button type="button" onClick={act(() => skip(10))} aria-label="Forward 10 seconds" data-tip="Forward 10 seconds (→)"><RotateCw {...icon} size={20} /><small>10</small></button>
              </>}
              {next && !led && <button type="button" onClick={act(onNext)} aria-label="Next episode" data-tip="Next episode"><SkipForward {...icon} size={20} /></button>}
              <div className="af-sound" onPointerEnter={(event) => { if (event.pointerType === "mouse") { if (step) lend(60_000); else focusFrame(); } }} onPointerLeave={() => { if (step) takeBack(); }}>
                <button type="button" className={cn("af-chrome__sound", !audible && "is-off")} onClick={act(toggleSound)} aria-label={audible ? "Mute" : "Unmute"} data-tip={`${audible ? "Mute" : "Unmute"} (M)`}>{audible ? <Volume2 {...icon} size={20} /> : <VolumeX {...icon} size={20} />}<kbd>M</kbd></button>
                {/* Vidup takes its volume from its own keys only, so this shows the level and the keys. */}
                {volume != null && !touchOnly && <span className="af-sound__level" role="img" aria-label={`Volume ${audible ? volume : 0}%, change it with the up and down arrow keys`}><b>{audible ? volume : 0}%</b><em>keys</em><kbd>↑</kbd><kbd>↓</kbd></span>}
              </div>
              <span className="af-chrome__time">{formatRuntime(shownTime)}<i>{clock.duration ? formatRuntime(clock.duration) : "–:––"}</i></span>
              <button type="button" onClick={act(() => open(live.current.time, { captions: !source.captions }))} aria-pressed={source.captions} aria-label="English captions" data-tip={source.captions ? "Captions on" : "Captions off"}>{source.captions ? <Captions {...icon} size={21} /> : <CaptionsOff {...icon} size={21} />}</button>
              <ShapeMenu {...(step ? { shapes: CUTS, shape: cut, onChoose: chooseCut } : { shape, onChoose: chooseShape })} shown={visible} locked={source.captions} onLocked={() => setNotice("shape")} onShaping={setShaping} onDone={focusFrame} />
              {step === "watch" && <button type="button" className="af-chrome__seat" onClick={act(() => stand.current?.())} aria-label="Change seat, the film plays on" data-tip="Change seat"><Armchair {...icon} size={20} /></button>}
              {!step && <button type="button" className="af-chrome__theatre" onClick={act(() => onCinema(true))} aria-label="Theatre" data-tip="Theatre"><Armchair {...icon} size={20} /></button>}
              <button type="button" className="af-chrome__gear" onClick={act(() => switchControls(false))} aria-label="Quality, servers and subtitles, in Vidup's player" data-tip="Quality, servers, subtitles"><Settings {...icon} size={20} /></button>
              <button type="button" onClick={act(toggleFullscreen)} aria-label={fullscreen || immersive ? "Exit full screen" : "Full screen"} data-tip="Full screen (F)"><FullscreenIcon {...icon} size={20} /></button>
            </div>
          </div>
        )}
        {immersive && !guarded && <button type="button" className="af-icon-button af-stage__exit" onClick={toggleFullscreen} aria-label="Exit full screen"><X {...icon} /></button>}
        {bars && guarded && phase !== "loading" && <p className="af-swipe"><ArrowUp size={18} strokeWidth={2} aria-hidden="true" />Swipe for full screen</p>}
        {notice && guarded && !waiting && !(immersive && notice === "sound" && appleTouch) && (
          <div className={cn("af-notice", notice === "sound" && appleTouch && "is-long", notice === "sound" && !appleTouch && !audible && "is-sound")} role="status">
            {notice === "sound" && appleTouch ? <>Safari keeps films silent here. Vidup's own player has sound, and ads.<button type="button" onClick={act(() => switchControls(false))}>Open it</button></> : notice === "quality" ? <>Playing in up to 1080p<button type="button" onClick={act(() => switchControls(false))}>Set 4K once</button></> : notice === "shape" ? <>Original shape while captions are on</> : notice === "room" ? <>The theatre could not open in this browser</> : notice === "resumed" ? <>Resumed at {formatRuntime(resumeAt)}<button type="button" onClick={act(() => { setNotice(""); open(0); })}>Start over</button></> : volumeOff ? <><strong>Press</strong> <kbd>↑</kbd> <strong>for sound</strong><small>The volume was turned all the way down.</small></> : audible ? <>Press <kbd>M</kbd> to mute, <kbd>↑</kbd> <kbd>↓</kbd> for volume</> : safari && !soundAllowed ? <><strong>Press</strong> <kbd>M</kbd> <strong>for sound</strong><small>For sound every time: Safari menu, Settings for {window.location.hostname}, Auto-Play, Allow All Auto-Play.</small></> : <>The sound is off{step && !touchOnly ? <>, press <kbd>M</kbd></> : null}<button type="button" onClick={act(toggleSound)}>Turn it on</button></>}
          </div>
        )}
        </dialog>
      </div>
      {!guarded && !waiting && (
        <div className="af-open-note">
          {touchOnly ? (
            <>
              <span>Every tap here opens an ad, unless your browser blocks ads. Then you get sound and quality too.</span>
              <button type="button" className="af-button" onClick={() => switchControls(true)}><ShieldCheck {...icon} />Ad-free controls</button>
              {stored(KEEP_KEY) !== "yes" && <button type="button" className="af-button" onClick={(event) => { store(KEEP_KEY, "yes"); event.currentTarget.hidden = true; }}>Keep this player</button>}
            </>
          ) : (
            <>
              <span>{adDue && "Your first click opens one ad tab, close it. "}For 4K, open the gear, then Quality, then 2160p. It stays for every film.</span>
              <button type="button" className="af-button" onClick={finishSetup}><Check {...icon} />Done</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

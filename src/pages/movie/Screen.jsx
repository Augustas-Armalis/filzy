import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Captions, CaptionsOff, LoaderCircle, Maximize, Minimize, Pause, Play, RefreshCw, RotateCcw, RotateCw, ShieldCheck, SkipForward,
  SlidersHorizontal, Volume2, VolumeX, X,
} from "lucide-react";
import { buildPlayerUrl, formatRuntime, VIDUP_ORIGIN, VIDUP_PROGRESS_KEY } from "@/lib/movie";
import { Artwork, icon, TitleArt } from "@/pages/movie/parts";
import { cn } from "@/lib/cn";

/*
  How this player stays ad-free: Vidup opens its ad from a mousedown listener
  inside its own frame, and it ignores playback messages from the parent page.
  Its keyboard shortcuts are real, though. So a transparent layer keeps every
  click out of the frame, and the frame keeps keyboard focus: Space, M, F and
  the arrows reach Vidup directly and act at once. Buttons that Vidup has no
  way to receive (pause, seek, captions) stop or reopen the frame at the
  current second.
*/
const SLOW_MS = 9000;
const STALL_MS = 25_000;
const BUFFER_MS = 60_000;
const IDLE_MS = 2600;
const NEXT_SECONDS = 10;

function isAppleTouch() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

const fullscreenNode = () => document.fullscreenElement || document.webkitFullscreenElement || null;

export function Screen({ media, details, resumeAt, next, covered, onNext, onProgress, onTrack }) {
  const [source, setSource] = useState(() => ({ startAt: resumeAt, captions: false, sequence: 0 }));
  const [phase, setPhase] = useState("loading");
  const [clock, setClock] = useState({ time: resumeAt, duration: 0 });
  const [audible, setAudible] = useState(true);
  // iPhone and iPad only allow sound after a tap inside the frame itself.
  const [guarded, setGuarded] = useState(() => !isAppleTouch());
  const [chrome, setChrome] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [immersive, setImmersive] = useState(false);
  const [scrub, setScrub] = useState(null);
  const [notice, setNotice] = useState(resumeAt > 0 ? "resumed" : "");
  const [countdown, setCountdown] = useState(null);
  const [started, setStarted] = useState(false);
  const [slow, setSlow] = useState(false);
  const stage = useRef(null);
  const frame = useRef(null);
  const live = useRef({ time: resumeAt, duration: 0, phase: "loading" });
  const idle = useRef(0);
  const clickTimer = useRef(0);
  const seekTimer = useRef(0);
  const pendingSeek = useRef(null);
  const lastSave = useRef(0);
  const lastReport = useRef(0);
  const announced = useRef(null);
  const filled = useRef(false);
  const leaving = useRef(false);
  live.current.phase = phase;

  // Without a time Vidup returns to its own saved spot, so "from the start" is 1.
  const url = useMemo(() => buildPlayerUrl(media, {
    autoPlay: true, poster: false, chromecast: true, theme: "FFFFFF", startAt: source.startAt || (source.sequence ? 1 : 0), sub: source.captions ? "en" : "off",
  }), [media.id, media.mediaType, media.season, media.episode, source]);

  // Before the first frame, a Space press inside Vidup makes it mute itself and
  // start again. Until then the page answers the keys.
  const focusFrame = useCallback(() => {
    if (covered || !frame.current || !["playing", "paused"].includes(live.current.phase)) return;
    frame.current.focus({ preventScroll: true });
  }, [covered]);

  const wake = useCallback(() => {
    setChrome(true);
    window.clearTimeout(idle.current);
    idle.current = window.setTimeout(() => setChrome(false), IDLE_MS);
  }, []);
  useEffect(() => { wake(); return () => { window.clearTimeout(idle.current); window.clearTimeout(clickTimer.current); window.clearTimeout(seekTimer.current); }; }, [wake]);

  const open = useCallback((time, patch = {}) => {
    const startAt = Math.max(0, Math.floor(time));
    live.current.time = startAt;
    setClock((current) => ({ ...current, time: startAt }));
    setCountdown(null);
    setStarted(false);
    setPhase("loading");
    setSource((current) => ({ ...current, ...patch, startAt, sequence: current.sequence + 1 }));
  }, []);

  const pause = useCallback(() => { setPhase("held"); setNotice(""); onTrack("player_pause", { currentTime: live.current.time, duration: live.current.duration, playing: false }); }, [onTrack]);
  const toggle = useCallback(() => {
    if (live.current.phase === "playing" || live.current.phase === "loading") pause();
    else open(live.current.time);
    wake();
  }, [open, pause, wake]);

  // Quick repeated skips add up and reopen the film once.
  const seek = useCallback((time) => {
    const limit = live.current.duration ? live.current.duration - 5 : Number.POSITIVE_INFINITY;
    const target = Math.max(0, Math.min(limit, time));
    pendingSeek.current = target;
    setClock((current) => ({ ...current, time: target }));
    window.clearTimeout(seekTimer.current);
    seekTimer.current = window.setTimeout(() => { pendingSeek.current = null; open(target); }, 450);
    wake();
  }, [open, wake]);
  const skip = useCallback((seconds) => seek((pendingSeek.current ?? live.current.time) + seconds), [seek]);

  const toggleFullscreen = useCallback(async () => {
    if (immersive) { setImmersive(false); return; }
    if (fullscreenNode()) { await (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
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
  }, [immersive]);

  useEffect(() => {
    const sync = () => {
      const node = fullscreenNode();
      const leave = () => (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      if (leaving.current && node) { leave(); return; }
      leaving.current = false;
      if (node && node === frame.current && filled.current) {
        // F inside Vidup while the stage is already full means "exit".
        leaving.current = true;
        leave();
        return;
      }
      filled.current = node === stage.current;
      if (node) setImmersive(false);
      setFullscreen(node === stage.current);
      // Vidup's own F key fills the screen with its frame, which would drop the
      // click guard. Swap it for the whole stage so the controls come along.
      if (node && node === frame.current && guarded) stage.current.requestFullscreen?.({ navigationUI: "hide" }).then(focusFrame).catch(() => {});
      else focusFrame();
    };
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
    return () => { document.removeEventListener("fullscreenchange", sync); document.removeEventListener("webkitfullscreenchange", sync); };
  }, [focusFrame, guarded]);

  useEffect(() => {
    document.documentElement.classList.toggle("af-immersive", immersive);
    return () => document.documentElement.classList.remove("af-immersive");
  }, [immersive]);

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
      const soundOn = Boolean(data.data.muted);
      live.current.time = time;
      if (duration) live.current.duration = duration;
      if (announced.current !== null && announced.current !== `${soundOn}${data.data.volume}`) wake();
      announced.current = `${soundOn}${data.data.volume}`;
      setAudible(soundOn);
      if (pendingSeek.current == null) setClock({ time, duration: live.current.duration });
      if (event === "ended") {
        setPhase("ended");
        if (next) setCountdown(NEXT_SECONDS);
      } else if (event === "play") {
        setStarted(true);
        setPhase((current) => (current === "paused" ? "playing" : current));
      } else if (event === "timeupdate" || event === "seeked" || event === "pause") {
        setPhase(playing ? "playing" : "paused");
      }
      const now = Date.now();
      if (event !== "timeupdate" || now - lastReport.current > 15_000) {
        lastReport.current = now;
        onTrack(`player_${event || "status"}`, { currentTime: time, duration, playing, muted: !soundOn, volume: Number(data.data.volume) || 0 });
      }
      if (duration && time && (event !== "timeupdate" || now - lastSave.current > 4000)) {
        lastSave.current = now;
        onProgress({ watched: event === "ended" ? duration : time, duration });
      }
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [next, onProgress, onTrack, wake]);

  useEffect(() => {
    setSlow(false);
    if (phase !== "loading") return undefined;
    const slowTimer = window.setTimeout(() => setSlow(true), SLOW_MS);
    const stallTimer = window.setTimeout(() => setPhase("stalled"), started ? BUFFER_MS : STALL_MS);
    return () => { window.clearTimeout(slowTimer); window.clearTimeout(stallTimer); };
  }, [phase, source.sequence, started]);
  useEffect(() => { if (phase === "playing" || phase === "paused") focusFrame(); }, [focusFrame, phase]);
  useEffect(() => {
    if (!notice || phase === "loading") return undefined;
    const timer = window.setTimeout(() => setNotice(""), notice === "resumed" ? 9000 : 5000);
    return () => window.clearTimeout(timer);
  }, [notice, phase === "loading"]);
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
      const action = {
        Space: toggle, KeyK: toggle, KeyF: toggleFullscreen, KeyC: () => open(live.current.time, { captions: !source.captions }),
        ArrowLeft: () => skip(-10), ArrowRight: () => skip(10), KeyM: () => { if (live.current.phase !== "loading") { setNotice("sound"); focusFrame(); } },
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
  }, [covered, focusFrame, immersive, open, skip, source.captions, toggle, toggleFullscreen]);

  const act = (action) => (event) => { event.stopPropagation(); action(); wake(); if (event.detail > 0) window.setTimeout(focusFrame, 0); };
  const pressSurface = (event) => {
    if (event.pointerType === "touch" || event.pointerType === "pen") {
      if (chrome) setChrome(false); else wake();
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

  const resting = phase === "held" || phase === "paused" || phase === "ended";
  const visible = chrome || phase !== "playing" || scrub != null;
  const shownTime = scrub ?? clock.time;
  const ratio = clock.duration ? Math.min(1, shownTime / clock.duration) : 0;
  const FullscreenIcon = fullscreen || immersive ? Minimize : Maximize;
  const heading = media.mediaType === "tv" ? `S${media.season || 1} E${media.episode || 1}` : "";

  return (
    <div className="af-theatre">
      <div
        ref={stage}
        className={cn("af-stage", guarded && !source.captions && "is-cropped", source.captions && "has-captions", immersive && "is-immersive", !guarded && "is-open", visible && "has-chrome")}
        data-phase={phase}
        onPointerMove={(event) => { if (event.pointerType === "mouse") wake(); }}
        onPointerLeave={(event) => { if (event.pointerType === "mouse" && phase === "playing") setChrome(false); }}
      >
        {phase !== "held" && (
          <iframe
            key={source.sequence}
            ref={frame}
            src={url}
            title={`${details.title || media.title} player`}
            allow="autoplay; fullscreen; picture-in-picture; encrypted-media; screen-wake-lock"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        )}
        {guarded && <div className="af-stage__guard" onPointerUp={pressSurface} />}
        {(guarded || phase === "stalled") && phase !== "playing" && (
          <div className="af-stage__cover">
            <Artwork src={details.background || details.image} type={media.mediaType} eager />
            {phase === "loading" && <div className="af-stage__rest" role="status"><LoaderCircle size={40} strokeWidth={1.5} className="af-spin" aria-label="Loading" />{slow && <span>{started ? "Buffering" : "The server is slow today. Still trying."}</span>}</div>}
            {resting && countdown == null && (
              <div className="af-stage__rest">
                <TitleArt media={{ ...media, ...details }} as="p" />
                {heading && <span className="af-stage__episode">{heading}</span>}
                <button type="button" className="af-stage__resume" onClick={act(() => (phase === "ended" ? open(0) : open(live.current.time)))} aria-label={phase === "ended" ? "Play again" : "Resume"}>{phase === "ended" ? <RotateCcw size={26} strokeWidth={1.75} aria-hidden="true" /> : <Play size={26} fill="currentColor" strokeWidth={0} aria-hidden="true" />}</button>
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
                <div className="af-stage__choices"><button type="button" className="af-button is-primary" onClick={act(() => open(live.current.time))}><RefreshCw {...icon} />Try again</button><button type="button" className="af-button" onClick={act(() => { setGuarded(false); setPhase("playing"); })}><SlidersHorizontal {...icon} />Change server</button></div>
              </div>
            )}
          </div>
        )}
        {guarded && phase !== "stalled" && countdown == null && (
          <div className="af-chrome">
            <div className="af-chrome__seek">
              <input
                type="range" min="0" max={Math.max(1, Math.floor(clock.duration))} step="1" value={Math.floor(shownTime)} disabled={!clock.duration}
                style={{ "--ratio": ratio }} aria-label="Position" aria-valuetext={`${formatRuntime(shownTime)} of ${formatRuntime(clock.duration)}`}
                onChange={(event) => { setScrub(Number(event.target.value)); wake(); }}
                onPointerUp={(event) => { seek(Number(event.currentTarget.value)); setScrub(null); }}
                onKeyUp={(event) => { if (scrub != null) { seek(Number(event.currentTarget.value)); setScrub(null); } }}
              />
              {scrub != null && <output style={{ "--ratio": ratio }}>{formatRuntime(scrub)}</output>}
            </div>
            <div className="af-chrome__row">
              <button type="button" onClick={act(toggle)} aria-label={resting ? "Play" : "Pause"} title={resting ? "Play (Space)" : "Pause (Space)"}>{resting ? <Play size={22} fill="currentColor" strokeWidth={0} aria-hidden="true" /> : <Pause size={22} fill="currentColor" strokeWidth={0} aria-hidden="true" />}</button>
              <button type="button" onClick={act(() => skip(-10))} aria-label="Back 10 seconds" title="Back 10 seconds (←)"><RotateCcw {...icon} size={20} /><small>10</small></button>
              <button type="button" onClick={act(() => skip(10))} aria-label="Forward 10 seconds" title="Forward 10 seconds (→)"><RotateCw {...icon} size={20} /><small>10</small></button>
              {next && <button type="button" onClick={act(onNext)} aria-label="Next episode" title="Next episode"><SkipForward {...icon} size={20} /></button>}
              <button type="button" className="af-chrome__sound" onClick={act(() => setNotice("sound"))} aria-label={`Sound is ${audible ? "on" : "off"}. Press M to change it`} title={`${audible ? "Mute" : "Unmute"} (M)`}>{audible ? <Volume2 {...icon} size={20} /> : <VolumeX {...icon} size={20} />}<kbd>M</kbd></button>
              <span className="af-chrome__time">{formatRuntime(shownTime)}<i>{clock.duration ? formatRuntime(clock.duration) : "–:––"}</i></span>
              <button type="button" onClick={act(() => open(live.current.time, { captions: !source.captions }))} aria-pressed={source.captions} aria-label="English captions" title={source.captions ? "Captions on" : "Captions off"}>{source.captions ? <Captions {...icon} size={21} /> : <CaptionsOff {...icon} size={21} />}</button>
              <button type="button" onClick={act(() => { setGuarded(false); setNotice(""); })} aria-label="Quality, servers and subtitles" title="Quality, servers and subtitles"><SlidersHorizontal {...icon} size={20} /></button>
              <button type="button" onClick={act(toggleFullscreen)} aria-label={fullscreen || immersive ? "Exit full screen" : "Full screen"} title="Full screen (F)"><FullscreenIcon {...icon} size={20} /></button>
            </div>
          </div>
        )}
        {immersive && !guarded && <button type="button" className="af-icon-button af-stage__exit" onClick={toggleFullscreen} aria-label="Exit full screen"><X {...icon} /></button>}
        {notice && guarded && (
          <div className="af-notice" role="status">
            {notice === "resumed" ? <>Resumed at {formatRuntime(resumeAt)}<button type="button" onClick={act(() => { setNotice(""); open(0); })}>Start over</button></> : <>Press <kbd>M</kbd> to {audible ? "mute" : "unmute"}, <kbd>↑</kbd> <kbd>↓</kbd> for volume</>}
          </div>
        )}
      </div>
      {!guarded && (
        <div className="af-open-note">
          <span>{audible ? "Vidup's own controls are on. A tap in the video can open an ad tab." : "Tap the speaker in the video for sound, then block ads."}</span>
          <button type="button" className="af-button" onClick={() => { setGuarded(true); wake(); window.setTimeout(focusFrame, 0); }}><ShieldCheck {...icon} />Block ads</button>
          <button type="button" className="af-button" onClick={toggleFullscreen}><Maximize {...icon} />Full screen</button>
        </div>
      )}
    </div>
  );
}

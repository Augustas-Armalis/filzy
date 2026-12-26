import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Share2 } from "lucide-react";
import { formatRuntime } from "@/lib/movie";
import { icon } from "@/pages/movie/parts";
import { CINEMA } from "@/pages/movie/theatre/cinema";
import { handheld } from "@/pages/movie/theatre/motion";
import { countdownText, premiereState, quickTimes, whenText } from "@/pages/movie/theatre/premiere";
import { rowLetter } from "@/pages/movie/theatre/rooms";
import { cn } from "@/lib/cn";

function Panel({ label, onClose, children }) {
  const node = useRef(null);
  useEffect(() => { node.current?.focus({ preventScroll: true }); }, []);
  return (
    <>
      <button type="button" className="af-panel__away" onClick={onClose} aria-label="Close" tabIndex={-1} />
      <div ref={node} className="af-panel" role="dialog" aria-label={label} tabIndex={-1}>{children}</div>
    </>
  );
}

function Toggle({ label, note, on, disabled, onChange }) {
  return (
    <button type="button" role="switch" aria-checked={on} disabled={disabled} className="af-panel__row" onClick={() => onChange(!on)}>
      <span>{label}{note && <small>{note}</small>}</span>
      <i className={cn("af-switch", on && "is-on")} aria-hidden="true" />
    </button>
  );
}

export function RoomPanel({ feel, onFeel, move, moveNote, onMove, touch, boom, boomNote, onBoom, onClose }) {
  const change = (name) => (value) => onFeel({ ...feel, [name]: value });
  return (
    <Panel label="Hall" onClose={onClose}>
      {move != null && <Toggle label={`Look by moving the ${handheld()}`} note={moveNote || "Turn it like a window into the hall"} on={move} disabled={!feel.room} onChange={onMove} />}
      {(CINEMA || !touch) && <Toggle label="Cinema sound" note={boomNote || (CINEMA ? "Deep bass, the hall's echo and light from the film itself. Chrome asks to share this tab" : "Needs Chrome on a computer")} on={boom} disabled={!CINEMA} onChange={onBoom} />}
      <Toggle label="Cinema hall" note="Off leaves only the film" on={feel.room} onChange={change("room")} />
      <label className={cn("af-panel__row af-panel__dial", !feel.room && "is-off")}>
        <span>House lights</span>
        <input type="range" min="0" max="100" step="1" value={feel.lights} disabled={!feel.room} style={{ "--ratio": feel.lights / 100 }} onChange={(event) => change("lights")(Number(event.target.value))} />
      </label>
      <Toggle label="Screen glow" note="Colours from the artwork" on={feel.glow} disabled={!feel.room} onChange={change("glow")} />
      <Toggle label="Seats in front" on={feel.rows} disabled={!feel.room} onChange={change("rows")} />
      <Toggle label="People" note="Drawn, not real guests" on={feel.people} disabled={!feel.room} onChange={change("people")} />
      <Toggle label="Opening sound" note="Chords as you enter and the lights go down" on={feel.swell} onChange={change("swell")} />
      {!touch && <Toggle label="Live reflections" note="The film mirrored in the hall" on={feel.live} disabled={!feel.room} onChange={change("live")} />}
      <Toggle label="Room tone" note="Quiet air, apart from the film" on={feel.tone} onChange={change("tone")} />
    </Panel>
  );
}

const localInput = (time) => { const date = new Date(time); return new Date(time - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };

export function PremierePanel({ premiere, room, row, length, now, copied, onShare, onCancel, onClose }) {
  const [choices] = useState(() => quickTimes());
  const [at, setAt] = useState(() => (premiere && premiere.at > Date.now() ? premiere.at : choices[1].at));
  const state = premiereState(premiere, now, length);
  const active = Boolean(premiere) && state.phase !== "over";
  const custom = !choices.some((choice) => choice.at === at);
  const earliest = useMemo(() => localInput(Date.now()), []);
  const late = at <= now;
  return (
    <Panel label="Premiere" onClose={onClose}>
      <h3>Premiere</h3>
      {active ? (
        <p>{state.phase === "waiting" ? `${whenText(premiere.at, now)}, in ${countdownText(state.left)}` : `Running, now at ${formatRuntime(state.elapsed)}`}</p>
      ) : (
        <>
          <div className="af-panel__times" role="group" aria-label="Start time">
            {choices.map((choice) => <button key={choice.label} type="button" aria-pressed={choice.at === at} onClick={() => setAt(choice.at)}>{choice.label}</button>)}
            <label className={cn(custom && "is-on")}><span>{custom ? whenText(at, now) : "Pick a time"}</span><input type="datetime-local" aria-label="Pick a time" min={earliest} value={localInput(at)} onChange={(event) => { const time = new Date(event.target.value).getTime(); if (time) setAt(time); }} /></label>
          </div>
        </>
      )}
      <p className="af-panel__small">{room.name}, row {rowLetter(row)}. Friends open the link, pick their own seat, and the film starts for everyone at the same moment. You won't see each other here.</p>
      <div className="af-panel__actions">
        <button type="button" className="af-button is-primary" disabled={!active && late} onClick={() => onShare(active ? premiere.at : at)}>{copied ? <Check {...icon} /> : <Share2 {...icon} />}<span aria-live="polite">{copied ? "Link copied" : !active && late ? "Pick a later time" : "Share link"}</span></button>
        {active && <button type="button" className="af-button" onClick={onCancel}>End it for me</button>}
      </div>
    </Panel>
  );
}

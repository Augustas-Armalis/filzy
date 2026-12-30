import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Dices, EyeOff, Mic, Move3d, Pause, Play, Projector, Share2 } from "lucide-react";
import { formatRuntime } from "@/lib/movie";
import { icon } from "@/pages/movie/parts";
import { useNames } from "@/pages/movie/theatre/names";
import { CINEMA } from "@/pages/movie/theatre/cinema";
import { paintPortrait } from "@/pages/movie/theatre/faces";
import { handheld } from "@/pages/movie/theatre/motion";
import { nameOf, newLook } from "@/pages/movie/theatre/party";
import { countdownText, premiereState, quickTimes, whenText } from "@/pages/movie/theatre/premiere";
import { rowLetter } from "@/pages/movie/theatre/rooms";
import { stillOf } from "@/pages/movie/theatre/Trailer";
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

function Dial({ label, value, disabled, onChange }) {
  return (
    <label className={cn("af-panel__row af-panel__dial", disabled && "is-off")}>
      <span>{label}</span>
      <input type="range" min="0" max="100" step="1" value={value} disabled={disabled} style={{ "--ratio": value / 100 }} onChange={(event) => onChange(Number(event.target.value))} />
    </label>
  );
}

export function RoomPanel({ led = false, lit, onLights, feel, onFeel, move, moveNote, onMove, onFly, onBooth, onClear, touch, boom, boomNote, onBoom, full, onFull, onClose }) {
  const change = (name) => (value) => onFeel({ ...feel, [name]: value });
  const sound = <Toggle label="Cinema sound" note={boomNote || (CINEMA ? "Big speakers and deep bass, moving with you. Chrome shows its sharing bar while it is on" : touch ? "Phones and tablets do not let a page touch the film's sound" : "This browser keeps the film's sound to itself. Chrome and Edge on a computer can do it")} on={boom} disabled={!CINEMA} onChange={onBoom} />;
  return (
    <Panel label="Hall" onClose={onClose}>
      {onFull && <Toggle label="Full screen" note={touch ? "Every time you come in" : "Every time you come in. F turns it on and off, holding Esc leaves it"} on={Boolean(full)} onChange={onFull} />}
      {!touch && sound}
      {boom && <Dial label="Bass" value={feel.bass} onChange={change("bass")} />}
      {boom && <Dial label="Loudness" value={feel.power} onChange={change("power")} />}
      <Toggle label="Film light" note="The film lights the seats, walls and floor" on={feel.glow} disabled={!feel.room} onChange={change("glow")} />
      <Toggle label="Shiny floor" note="A black mirror in front of the screen" on={Boolean(feel.shine)} disabled={!feel.room} onChange={change("shine")} />
      <Dial label="House lights" value={lit} disabled={!feel.room || led} onChange={onLights} />
      {move != null && <Toggle label={`Look by moving the ${handheld()}`} note={moveNote || "Turn it like a window into the hall"} on={move} disabled={!feel.room} onChange={onMove} />}
      {onFly && <button type="button" className="af-panel__row" onClick={onFly}><span>Fly around<small>The film keeps playing</small></span><Move3d {...icon} size={20} /></button>}
      {onBooth && <button type="button" className="af-panel__row" onClick={onBooth}><span>Projection booth<small>Pick the trailer and start the film from there</small></span><Projector {...icon} size={20} /></button>}
      {onClear && <button type="button" className="af-panel__row" onClick={onClear}><span>Hide all buttons<small>Tap anywhere to bring them back</small></span><EyeOff {...icon} size={20} /></button>}
      <Toggle label="Cinema hall" note="Off leaves only the film" on={feel.room} onChange={change("room")} />
      <Toggle label="Seats in front" on={feel.rows} disabled={!feel.room} onChange={change("rows")} />
      <Toggle label="Extras" note="Drawn guests in the other seats" on={feel.extras} disabled={!feel.room} onChange={change("extras")} />
      <Toggle label="Opening sound" note="Chords as you enter and the lights go down" on={feel.swell} onChange={change("swell")} />
      {touch && sound}
    </Panel>
  );
}

// Which trailer is on, with a picture of each.
export function ReelPanel({ trailers, at, onPick, onClose, on, halted, onHalt, clock, onSeek, volume, onVolume, film, held, onFilm }) {
  const names = useNames(trailers);
  const [scrub, setScrub] = useState(null);
  const spot = scrub ?? clock.time;
  const jump = (value) => { if (scrub == null) return; onSeek(Number(value)); setScrub(null); };
  return (
    <Panel label="Trailers" onClose={onClose}>
      <h3>Trailers</h3>
      {film && <p className="af-reels__note">Pick one any time. The film waits where it is.</p>}
      {held && <button type="button" className="af-button is-primary af-reels__film" onClick={onFilm}><Play {...icon} fill="currentColor" />Back to the film</button>}
      {on && clock.duration > 0 && (
        <div className="af-reels__play">
          <button type="button" className="af-room__icon" aria-label={halted ? "Play the trailer" : "Pause the trailer"} onClick={onHalt}>{halted ? <Play {...icon} size={20} /> : <Pause {...icon} size={20} />}</button>
          <input type="range" min="0" max={clock.duration} step="1" value={spot} style={{ "--ratio": spot / clock.duration }} aria-label="Trailer position" aria-valuetext={formatRuntime(spot)} onChange={(event) => setScrub(Number(event.target.value))} onPointerUp={(event) => jump(event.currentTarget.value)} onKeyUp={(event) => jump(event.currentTarget.value)} />
          <span>{formatRuntime(spot)} / {formatRuntime(clock.duration)}</span>
        </div>
      )}
      {on && volume != null && <Dial label="Volume" value={volume} onChange={onVolume} />}
      <div className="af-reels" role="radiogroup" aria-label="Trailers">
        {trailers.map((trailer, index) => (
          <button key={trailer.id} type="button" role="radio" aria-checked={index === at} onClick={() => onPick(index)}>
            <img src={stillOf(trailer.id, "mqdefault")} alt="" width={112} height={63} loading="lazy" />
            <span>{names[index] || `Trailer ${index + 1}`}</span>
            {index === at && <Check {...icon} size={18} />}
          </button>
        ))}
      </div>
    </Panel>
  );
}

const localInput = (time) => { const date = new Date(time); return new Date(time - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };

function Face({ look, size = 40 }) {
  const node = useRef(null);
  useEffect(() => { if (node.current) paintPortrait(node.current, look); }, [look]);
  return <canvas ref={node} className="af-face" width={size * 2} height={size * 2} style={{ width: size, height: size }} aria-hidden="true" />;
}

export function PremierePanel({ premiere, room, row, length, now, copied, people = [], me, hosting, show, onMe, onShare, onCancel, onClose }) {
  const [choices] = useState(() => quickTimes());
  const [at, setAt] = useState(() => (premiere && premiere.at > Date.now() ? premiere.at : choices[1].at));
  const state = premiereState(premiere, now, length);
  const active = Boolean(premiere) && (Boolean(show) || state.phase !== "over");
  const others = people.filter((person) => !person.me);
  const custom = !choices.some((choice) => choice.at === at);
  const earliest = useMemo(() => localInput(Date.now()), []);
  const late = at <= now;
  return (
    <Panel label="Premiere" onClose={onClose}>
      <h3>Watch together</h3>
      {active ? (
        <p>{show ? (show.playing ? "The film is running" : "The host paused the film") : state.phase === "waiting" ? `${whenText(premiere.at, now)}, in ${countdownText(state.left)}` : `Running, now at ${formatRuntime(state.elapsed)}`}</p>
      ) : (
        <>
          <div className="af-panel__times" role="group" aria-label="Start time">
            {choices.map((choice) => <button key={choice.label} type="button" aria-pressed={choice.at === at} onClick={() => setAt(choice.at)}>{choice.label}</button>)}
            <label className={cn(custom && "is-on")}><span>{custom ? whenText(at, now) : "Pick a time"}</span><input type="datetime-local" aria-label="Pick a time" min={earliest} value={localInput(at)} onChange={(event) => { const time = new Date(event.target.value).getTime(); if (time) setAt(time); }} /></label>
          </div>
        </>
      )}
      <div className="af-you">
        <Face look={me.look} size={44} />
        <input type="text" aria-label="Your name" maxLength={18} placeholder={nameOf(me.look)} value={me.name} autoComplete="off" spellCheck={false} onChange={(event) => onMe({ name: event.target.value })} />
        <button type="button" aria-label="Another face" title="Another face" onClick={() => onMe({ look: newLook() })}><Dices {...icon} size={20} /></button>
      </div>
      {others.length > 0 && (
        <ul className="af-guests" aria-label="Here now">
          {others.slice(0, 12).map((person) => <li key={person.id}><Face look={person.look} size={24} />{person.name}{person.host ? ", host" : ""}{person.mic && <Mic {...icon} size={14} aria-label="talking" />}</li>)}
          {others.length > 12 && <li>and {others.length - 12} more</li>}
        </ul>
      )}
      <p className="af-panel__small">{room.name}, row {rowLetter(row)}. Friends who open the link sit down beside you. You see and hear each other, and the film runs for everyone at once. {premiere?.party && !hosting ? "The host runs the film, the trailer and the lights." : "You run the film, the trailer, the lights and the countdown for everyone."} Names and voices only pass through, nothing is saved.</p>
      <div className="af-panel__actions">
        <button type="button" className="af-button is-primary" disabled={!active && late} onClick={() => onShare(active ? premiere.at : at)}>{copied ? <Check {...icon} /> : <Share2 {...icon} />}<span aria-live="polite">{copied ? "Link copied" : !active && late ? "Pick a later time" : "Share link"}</span></button>
        {active && <button type="button" className="af-button" onClick={onCancel}>End it for me</button>}
      </div>
    </Panel>
  );
}

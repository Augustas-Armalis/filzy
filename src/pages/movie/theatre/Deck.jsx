import { Clapperboard, LampCeiling, Pause, Play, RotateCcw, RotateCw, SkipBack, SkipForward, Volume2, VolumeX } from "lucide-react";
import { formatRuntime } from "@/lib/movie";
import { icon } from "@/pages/movie/parts";
import { CUTS } from "@/pages/movie/theatre/shapes";
import { cn } from "@/lib/cn";

/*
  The player's controls on the cinema screen itself, for when you fly around. The
  dot in the middle is the pointer: Theatre.jsx lays this sheet on the screen in
  metres, looks which button is under the dot and presses it. Fingers press the
  buttons themselves. Whoever does not run the show only gets the sound.
*/
export const DECK = { width: 1000, height: 370, pad: 40 };

export function Deck({ node, shown, may, running, playing, clock, audible, shape, trailer, halted, sound, more, lit, onPlay, onSkip, onSeek, onSound, onShape, onTrailer, onTape, onLights }) {
  const ratio = clock.duration ? Math.min(1, clock.time / clock.duration) : 0;
  const button = (label, Icon, onClick, { main = false, off = false, solid = false, small } = {}) => (
    <button key={label} type="button" className={cn(main && "is-main", off && "is-off")} aria-label={label} data-label={label} onClick={onClick}>
      <Icon {...icon} size={main ? 68 : 56} {...(solid ? { fill: "currentColor", strokeWidth: 0 } : null)} />{small && <small>{small}</small>}
    </button>
  );
  const lamp = may && button(lit ? "Lights down" : "Lights up", LampCeiling, onLights, { off: !lit });
  return (
    <div ref={node} className="af-deck" data-on={shown || undefined} aria-hidden={!shown} style={{ width: DECK.width, height: DECK.height }} data-lone={!running || undefined}>
      {running ? <>
        {may && <button type="button" className="af-deck__bar" aria-label="Position" data-label="Jump here" onClick={onSeek}><i style={{ "--ratio": ratio }} /></button>}
        <div className="af-deck__row">
          {may && <>
            {button("Back 10 seconds", RotateCcw, () => onSkip(-10), { small: "10" })}
            {button(playing ? "Pause" : "Play", playing ? Pause : Play, onPlay, { main: true, solid: true })}
            {button("Forward 10 seconds", RotateCw, () => onSkip(10), { small: "10" })}
          </>}
          {button(audible ? "Mute" : "Sound", audible ? Volume2 : VolumeX, onSound, { off: !audible })}
          {lamp}
          {clock.duration > 0 && <time>{formatRuntime(clock.time)} / {formatRuntime(clock.duration)}</time>}
        </div>
        {may && <div className="af-deck__cuts">{CUTS.map(({ id, label }) => <button key={id} type="button" aria-pressed={id === shape} aria-label={`Screen ${label}`} data-label={id === "original" ? "Original shape" : label} onClick={() => onShape(id)}>{id === "original" ? "Original" : label.replace(":1", "")}</button>)}</div>}
      </> : (
        <div className="af-deck__row is-lone">
          {may && button("Watch the film", Play, onPlay, { main: true, solid: true })}
          {trailer && may && more && button("Trailer before", SkipBack, () => onTape(-1))}
          {trailer && may && button(halted ? "Play the trailer" : "Pause the trailer", halted ? Clapperboard : Pause, onTrailer, { off: halted })}
          {trailer && may && more && button("Next trailer", SkipForward, () => onTape(1))}
          {trailer && button(sound ? "Mute" : "Sound", sound ? Volume2 : VolumeX, onSound, { off: !sound })}
          {lamp}
        </div>
      )}
    </div>
  );
}

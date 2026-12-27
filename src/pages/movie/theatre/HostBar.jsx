import { useEffect, useRef, useState } from "react";
import { Clapperboard, Crown, LampCeiling, Pause, Play, Timer, TimerOff } from "lucide-react";
import { icon } from "@/pages/movie/parts";
import { paintPortrait } from "@/pages/movie/theatre/faces";
import { countdownText } from "@/pages/movie/theatre/premiere";
import { cn } from "@/lib/cn";

/*
  What the host does with the hall, for everybody to see. The host gets buttons,
  the others the same row as a sign: who runs the show, whether the film or the
  trailer is on, how bright the lights are, and how long until it starts.
*/
const WAITS = [[10_000, "10 s"], [60_000, "1 min"], [300_000, "5 min"]];

export function Head({ look }) {
  const node = useRef(null);
  useEffect(() => { if (node.current) paintPortrait(node.current, look); }, [look]);
  return <canvas ref={node} className="af-face" width={56} height={56} aria-hidden="true" />;
}

export function HostBar({ hosting, host, playing, running, trailer, halted, lights, left, counting, onPlay, onTrailer, onLights, onWait }) {
  const [asking, setAsking] = useState(false);
  useEffect(() => { if (counting || running) setAsking(false); }, [counting, running]);
  const lit = lights > 30;
  const clock = left > 0 && <b className={cn("af-host__clock", left <= 10 && "is-near")} role="timer" aria-label={`Starts in ${countdownText(left)}`}>{countdownText(left)}</b>;
  if (!hosting) {
    if (!host && !clock) return null;
    return (
      <div className="af-host is-sign" role="status" aria-label={host ? `${host.name} runs the show` : undefined}>
        {host && <span className="af-host__who"><Head look={host.look} /><Crown {...icon} size={12} aria-hidden="true" /><em>{host.name}</em></span>}
        {host && (running
          ? <i title={playing ? "The film is running" : "The film is paused"}>{playing ? <Play {...icon} size={17} /> : <Pause {...icon} size={17} />}</i>
          : trailer && <i title={halted ? "The trailer is paused" : "The trailer is on"} className={cn(halted && "is-off")}><Clapperboard {...icon} size={17} /></i>)}
        {host && <i title={lit ? "The lights are up" : "The lights are down"} className={cn(!lit && "is-off")}><LampCeiling {...icon} size={17} /></i>}
        {clock}
      </div>
    );
  }
  return (
    <div className="af-host" role="group" aria-label="Run the show for everyone">
      {asking ? <>
        {WAITS.map(([time, label]) => <button key={time} type="button" className="af-host__wait" onClick={() => { onWait(time); setAsking(false); }}>{label}</button>)}
        <button type="button" className="af-host__button" aria-label="No countdown" onClick={() => setAsking(false)}><TimerOff {...icon} size={19} /></button>
      </> : <>
        <button type="button" className="af-host__button is-main" aria-label={playing ? "Pause the film for everyone" : "Play the film for everyone"} title={playing ? "Pause for everyone" : "Play for everyone"} onClick={onPlay}>{playing ? <Pause {...icon} size={19} fill="currentColor" strokeWidth={0} /> : <Play {...icon} size={19} fill="currentColor" strokeWidth={0} />}</button>
        {trailer && !running && <button type="button" className={cn("af-host__button", halted && "is-off")} aria-pressed={!halted} aria-label={halted ? "Play the trailer for everyone" : "Pause the trailer for everyone"} title={halted ? "Trailer, for everyone" : "Pause the trailer"} onClick={onTrailer}><Clapperboard {...icon} size={19} /></button>}
        <button type="button" className={cn("af-host__button", !lit && "is-off")} aria-pressed={lit} aria-label={lit ? "Lights down for everyone" : "Lights up for everyone"} title={lit ? "Lights down" : "Lights up"} onClick={onLights}><LampCeiling {...icon} size={19} /></button>
        {!running && (counting
          ? <button type="button" className="af-host__button" aria-label="Stop the countdown" title="Stop the countdown" onClick={() => onWait(0)}><TimerOff {...icon} size={19} /></button>
          : <button type="button" className="af-host__button" aria-label="Start with a countdown" title="Countdown" onClick={() => setAsking(true)}><Timer {...icon} size={19} /></button>)}
        {clock}
      </>}
    </div>
  );
}

import { useEffect, useState } from "react";
import { LampCeiling, Pause, Play, Projector, SkipBack, SkipForward, Undo2, Volume2, VolumeX } from "lucide-react";
import { describe } from "@/pages/movie/Extras";
import { icon } from "@/pages/movie/parts";
import { stillOf } from "@/pages/movie/theatre/Trailer";
import { cn } from "@/lib/cn";

/*
  The bar at the bottom while you fly and the film has not started: start it, choose and
  run the trailer, the lights, and the way to the projection booth. In the booth every
  trailer is a film box on the desk. Once the film runs, the player's own bar takes over.
  In a party only the host gets the buttons that change something for everybody.
*/
export function useNames(trailers) {
  const [names, setNames] = useState([]);
  const ids = trailers.map(({ id }) => id).join();
  useEffect(() => {
    if (!ids) return undefined;
    const control = new AbortController();
    Promise.all(trailers.map((trailer) => describe(trailer, control.signal))).then((all) => { if (!control.signal.aborted) setNames(all.map((item) => item?.title)); });
    return () => control.abort();
  }, [ids]);
  return names;
}

function Boxes({ trailers, at, onPick }) {
  const names = useNames(trailers);
  return (
    <div className="af-boxes" role="radiogroup" aria-label="Trailers">
      {trailers.map((trailer, index) => (
        <button key={trailer.id} type="button" role="radio" aria-checked={index === at} style={{ "--index": index }} onClick={() => onPick(index)}>
          <img src={stillOf(trailer.id, "mqdefault")} alt="" width={168} height={94} draggable={false} />
          <span>{names[index] || `Trailer ${index + 1}`}</span>
        </button>
      ))}
    </div>
  );
}

export function FlyBar({ may, host, started, inside, trailers, at, keys, halted, sound, lit, onStart, onTrailer, onTape, onPick, onSound, onLights, onBooth }) {
  const button = (label, key, Icon, onClick, { off = false, solid = false } = {}) => (
    <button type="button" className={cn(off && "is-off")} aria-label={label} title={key ? `${label} (${key})` : label} onClick={onClick}><Icon {...icon} size={20} {...(solid ? { fill: "currentColor", strokeWidth: 0 } : null)} />{keys && key && <kbd>{key}</kbd>}</button>
  );
  // Always all of them, so that nothing moves under the cursor while a trailer loads.
  const trailer = trailers.length > 0;
  const more = may && trailers.length > 1;
  return (
    <div className={cn("af-fly", inside && "is-booth")} role="group" aria-label={inside ? "Projection booth" : "Controls"}>
      {inside && may && !started && trailers.length > 0 && <Boxes trailers={trailers} at={at} onPick={onPick} />}
      <div className="af-fly__row">
        {!started && (may ? <button type="button" className="af-button is-primary" onClick={onStart}><Play {...icon} size={18} fill="currentColor" strokeWidth={0} />Start the film{keys && <kbd>K</kbd>}</button> : <p>{host ? `${host} starts the film` : "The film starts by itself"}</p>)}
        {!started && more && button("Trailer before", "", SkipBack, () => onTape(-1))}
        {!started && may && trailer && button(halted ? "Play the trailer" : "Pause the trailer", "P", halted ? Play : Pause, onTrailer, { solid: true })}
        {!started && more && button("Next trailer", "N", SkipForward, () => onTape(1))}
        {!started && trailer && button(sound ? "Mute the trailer" : "Trailer sound", "M", sound ? Volume2 : VolumeX, onSound, { off: !sound })}
        {may && button(lit ? "Lights down" : "Lights up", "L", LampCeiling, onLights, { off: !lit })}
        {may && button(inside ? "Back to the hall" : "Projection booth", "B", inside ? Undo2 : Projector, onBooth)}
      </div>
    </div>
  );
}

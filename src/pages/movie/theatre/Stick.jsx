import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { icon } from "@/pages/movie/parts";
import { isTurned, turnDrag } from "@/pages/movie/theatre/turned";

const REACH = 44;

// Flying with fingers: the left thumb moves, the right one climbs and sinks, and
// a drag anywhere else looks around.
export function Stick({ onMove, onLift, flat = false }) {
  const base = useRef(null);
  const from = useRef(null);
  const [knob, setKnob] = useState([0, 0]);
  useEffect(() => () => { onMove(0, 0); onLift(0); }, [onLift, onMove]);
  const push = (event) => {
    if (from.current?.id !== event.pointerId) return;
    const { dx, dy } = turnDrag(isTurned(base.current), event.clientX - from.current.x, event.clientY - from.current.y);
    const far = Math.max(1, Math.hypot(dx, dy) / REACH);
    const [x, y] = [dx / far, dy / far];
    setKnob([x, y]);
    onMove(x / REACH, -y / REACH);
  };
  const press = (event) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const box = event.currentTarget.getBoundingClientRect();
    from.current = { id: event.pointerId, x: box.left + box.width / 2, y: box.top + box.height / 2 };
    push(event);
  };
  const release = () => { from.current = null; setKnob([0, 0]); onMove(0, 0); };
  const lift = (way) => ({
    onPointerDown: (event) => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); onLift(way); },
    onPointerUp: () => onLift(0), onPointerCancel: () => onLift(0), onContextMenu: (event) => event.preventDefault(),
  });
  return (
    <>
      <div ref={base} className="af-stick" onPointerDown={press} onPointerMove={push} onPointerUp={release} onPointerCancel={release} aria-hidden="true">
        <i style={{ transform: `translate(${knob[0]}px, ${knob[1]}px)` }} />
      </div>
      {!flat && <div className="af-lift">
        <button type="button" aria-label="Up" {...lift(1)}><ChevronUp {...icon} size={24} /></button>
        <button type="button" aria-label="Down" {...lift(-1)}><ChevronDown {...icon} size={24} /></button>
      </div>}
    </>
  );
}

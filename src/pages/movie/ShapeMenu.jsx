import { useCallback, useEffect, useRef, useState } from "react";
import { Crop } from "lucide-react";
import { SHAPES } from "@/pages/movie/theatre/shapes";
import { icon } from "@/pages/movie/parts";
import { cn } from "@/lib/cn";

const GRACE_MS = 180;
const MORPH_MS = 600;

/*
  The options sit side by side, so the pointer can leave upwards or downwards
  without crossing another one. Pointing at an option is choosing it. Nothing
  around the picture moves while it changes, so the pointer stays on target.
*/
export function ShapeMenu({ shapes = SHAPES, shape, shown, locked, onChoose, onLocked, onShaping, onDone }) {
  const [open, setOpen] = useState(false);
  const leaving = useRef(0);
  const button = useRef(null);
  const group = useRef(null);
  const at = Math.max(0, shapes.findIndex(({ id }) => id === shape));
  const live = open && shown && !locked;

  const stay = useCallback(() => window.clearTimeout(leaving.current), []);
  useEffect(() => stay, [stay]);
  useEffect(() => { if (!shown || locked) setOpen(false); }, [shown, locked]);
  // The frame only eases between shapes, never on a resize or in full screen.
  useEffect(() => {
    if (live) { onShaping(true); return undefined; }
    const timer = window.setTimeout(() => onShaping(false), MORPH_MS);
    return () => window.clearTimeout(timer);
  }, [live, onShaping]);

  const enter = (event) => { if (event.pointerType === "mouse" && !locked) { stay(); setOpen(true); } };
  const leave = (event) => { if (event.pointerType === "mouse") { stay(); leaving.current = window.setTimeout(() => setOpen(false), GRACE_MS); } };
  const press = (event) => {
    event.stopPropagation();
    if (locked) { onLocked(); return; }
    const pointed = event.detail > 0 && window.matchMedia("(hover: hover)").matches;
    setOpen((now) => pointed || !now);
    if (event.detail > 0) window.setTimeout(onDone, 0);
  };
  const keys = (event) => {
    if (!live) return;
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setOpen(false); button.current?.focus(); return; }
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (at + step + shapes.length) % shapes.length;
    onChoose(shapes[next].id);
    group.current?.children[next]?.focus();
  };

  return (
    <div
      className={cn("af-shape", live && "is-live")} onPointerEnter={enter} onPointerLeave={leave} onKeyDown={keys}
      onBlur={(event) => { if (event.relatedTarget instanceof HTMLElement && !event.currentTarget.contains(event.relatedTarget) && event.relatedTarget.tagName !== "IFRAME") setOpen(false); }}
    >
      <button ref={button} type="button" onClick={press} aria-expanded={live} aria-label={`Screen shape, ${locked ? "auto while captions are on" : shapes[at].label}`} data-tip={live ? undefined : "Screen shape"}><Crop {...icon} size={20} /></button>
      <div ref={group} className="af-shape__menu" role="radiogroup" aria-label="Screen shape" style={{ "--at": at, "--count": shapes.length }} data-count={shapes.length} inert={!live}>
        {shapes.map(({ id, label, ratio }) => (
          <button
            key={id} type="button" role="radio" aria-checked={id === shape} tabIndex={id === shape ? 0 : -1} data-shape={id}
            onPointerEnter={(event) => { if (event.pointerType === "mouse" && live) onChoose(id); }}
            onClick={(event) => { event.stopPropagation(); onChoose(id); if (event.detail > 0) window.setTimeout(onDone, 0); }}
          ><i aria-hidden="true" style={ratio && { "--ratio": ratio }} data-ratio={ratio} />{label}</button>
        ))}
      </div>
    </div>
  );
}

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, animate, motion, useReducedMotion } from "framer-motion";
import { Loader, ChevronDown, Check, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { iconSwap, phaseSwap, resize, swap } from "@/lib/motion";

/*
  Shared Filzy design-system primitives. Everything here speaks the same visual
  language as the home page: white/50 glass cards, 9–12px radii, black `text`
  for active/primary, `border`/white for resting, Geist body + Casser display,
  and blur-fade motion. New pages compose these instead of re-inlining Tailwind.
*/

// ---------------------------------------------------------------------------
// AutoHeight — follows its content's height smoothly. Animating the real height
// (instead of scaling the card, as a layout animation does) keeps text, borders
// and corners crisp while it moves. The height is released at rest, so a card
// can never get stuck at a stale size.
// ---------------------------------------------------------------------------
export function AutoHeight({ children, className }) {
  const outerRef = useRef(null);
  const innerRef = useRef(null);
  const still = useReducedMotion();
  const stillRef = useRef(still);
  stillRef.current = still;

  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    let known = inner.offsetHeight;
    let playback = null;
    const observer = new ResizeObserver(() => {
      const next = inner.offsetHeight;
      if (Math.abs(next - known) < 1) return;
      const from = playback ? outer.offsetHeight : known;
      known = next;
      playback?.stop();
      if (stillRef.current || document.visibilityState === "hidden") {
        outer.style.height = "";
        playback = null;
        return;
      }
      outer.style.height = `${from}px`;
      playback = animate(outer, { height: next }, {
        ...resize,
        onComplete: () => {
          outer.style.height = "";
          playback = null;
        },
      });
    });
    observer.observe(inner);
    return () => {
      observer.disconnect();
      playback?.stop();
      outer.style.height = "";
    };
  }, []);

  return (
    <div ref={outerRef} className={className}>
      <div ref={innerRef} className="relative">{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// GlassCard — the floating white/50 glass panel.
// ---------------------------------------------------------------------------
export function GlassCard({ children, className, width = "max-w-[400px]", innerClassName }) {
  return (
    <div className={cn("glass-surface w-full overflow-hidden rounded-2xl border border-white/30 bg-white/55", width, className)}>
      <AutoHeight>
        <div className={cn("flex flex-col gap-[8px] p-[8px]", innerClassName)}>{children}</div>
      </AutoHeight>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Phases — swaps one step of a flow for the next inside the same card. The old
// step fades while the new one already takes its place, and the card follows.
// ---------------------------------------------------------------------------
export function Phases({ id, children, className }) {
  return (
    <AnimatePresence initial={false} mode="popLayout">
      <motion.div key={id} {...phaseSwap} className={cn("flex w-full flex-col gap-[8px]", className)}>
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

// ---------------------------------------------------------------------------
// ScrollFade — a capped list whose edges fade only where more is hidden.
// ---------------------------------------------------------------------------
export function ScrollFade({ className, contentClassName, children }) {
  const ref = useRef(null);
  const contentRef = useRef(null);
  useLayoutEffect(() => {
    const element = ref.current;
    const update = () => {
      const hidden = element.scrollHeight - element.clientHeight;
      const top = hidden > 1 ? Math.min(element.scrollTop, 24) : 0;
      const bottom = hidden > 1 ? Math.min(Math.max(hidden - element.scrollTop, 0), 24) : 0;
      const mask = top || bottom ? `linear-gradient(to bottom, transparent 0, #000 ${top}px, #000 calc(100% - ${bottom}px), transparent 100%)` : "none";
      element.style.maskImage = mask;
      element.style.webkitMaskImage = mask;
    };
    update();
    element.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(element);
    observer.observe(contentRef.current);
    return () => {
      element.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, []);
  return (
    <div ref={ref} className={cn("overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", className)}>
      <div ref={contentRef} className={cn("relative flex flex-col gap-[4px]", contentClassName)}>{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// IconButton — square white button. The icon morphs when it changes.
// ---------------------------------------------------------------------------
export function IconButton({ label, Icon, onClick, className, disabled, expanded }) {
  const name = Icon.displayName || Icon.name;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-expanded={expanded}
      disabled={disabled}
      onClick={onClick}
      className={cn("press relative flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[11px] border border-border bg-white text-text hover:bg-white-hover disabled:opacity-50", className)}
    >
      <AnimatePresence initial={false}>
        <motion.span key={name} {...iconSwap} className="absolute flex">
          <Icon size={16} strokeWidth={1.33} absoluteStrokeWidth />
        </motion.span>
      </AnimatePresence>
    </button>
  );
}

// ---------------------------------------------------------------------------
// TabBar — the row of equal-width pill tabs (active = solid black).
// tabs: [{ id, label, Icon }]
// ---------------------------------------------------------------------------
export function TabBar({ tabs, activeId, onChange }) {
  return (
    <div className="flex w-full flex-row items-center justify-center gap-[4px]">
      {tabs.map(({ id, label, Icon }) => {
        const isActive = id === activeId;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onChange(id)}
            className={cn(
              "press flex h-[34px] w-full cursor-pointer items-center justify-center gap-[4px] rounded-[9px] border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text/20",
              isActive
                ? "border-text bg-text hover:border-text-hover hover:bg-text-hover"
                : "border-border bg-white hover:bg-white-hover",
            )}
          >
            {Icon && (
              <Icon
                size={16}
                strokeWidth={1.33}
                absoluteStrokeWidth
                className={cn("transition-colors duration-150", isActive ? "text-white" : "text-alt-text")}
              />
            )}
            <span className={cn("text-[14px] transition-colors duration-150", isActive ? "text-white" : "text-alt-text")}>
              {label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// CtaButton — the primary black button with the Casser display label that
// blur-swaps when the label changes. Disabled = dimmed + non-interactive.
// ---------------------------------------------------------------------------
export function CtaButton({ label, onClick, disabled, busy, busyLabel = "Working…", onCancel, quiet = false, progress, className }) {
  const blocked = disabled || (busy && !onCancel);
  return (
    <button
      type="button"
      disabled={blocked}
      aria-busy={busy || undefined}
      onClick={disabled ? undefined : busy && onCancel ? onCancel : onClick}
      className={cn(
        "press relative flex h-[38px] w-full items-center justify-center overflow-hidden rounded-[11px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text/25 focus-visible:ring-offset-2",
        quiet ? "border border-border bg-white text-text" : "bg-text text-white",
        progress != null ? "cursor-default" : disabled ? "cursor-not-allowed opacity-50" : busy && !onCancel ? "cursor-wait opacity-90" : quiet ? "cursor-pointer hover:bg-white-hover" : "cursor-pointer hover:bg-text-hover",
        className,
      )}
    >
      {progress != null && <span className="absolute inset-0 origin-left bg-white/20 transition-transform duration-300 ease-out" style={{ transform: `scaleX(${Math.max(0, Math.min(1, progress))})` }} />}
      <AnimatePresence initial={false}>
        <motion.span
          key={busy ? "busy" : String(label).replace(/\d+%?/g, "#")}
          {...swap}
          className="absolute inset-0 flex items-center justify-center gap-[7px] font-normal font-casser text-[16px] tabular-nums"
        >
          {busy && <Loader size={15} strokeWidth={1.6} absoluteStrokeWidth className="animate-spin" />}
          {busy ? busyLabel : label}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}

// ---------------------------------------------------------------------------
// GhostButton — white bordered secondary button (Add more / Reset style).
// ---------------------------------------------------------------------------
export function GhostButton({ children, onClick, Icon, className, type = "button" }) {
  return (
    <button
      type={type}
      onClick={onClick}
      className={cn(
        "press relative flex h-[30px] cursor-pointer items-center justify-center gap-[5px] rounded-[9px] border border-border bg-white pl-[8px] pr-[10px] after:absolute after:-inset-[6px] after:content-[\"\"] hover:bg-white-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text/20",
        className,
      )}
    >
      {Icon && <Icon size={16} strokeWidth={1.17} absoluteStrokeWidth className="text-text" aria-hidden="true" />}
      <span className="text-[14px] text-text">{children}</span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// StackIcon — the two-offset-cards motif used across empty/loading states.
// ---------------------------------------------------------------------------
export function StackIcon({ Icon, spin = false, lifted = false, iconClassName }) {
  return (
    <div className="relative h-[44px] w-[48px]">
      <div className="absolute inset-0 m-auto h-[32px] w-[32px] -translate-x-[2px] translate-y-[4px] -rotate-[15deg] rounded-[9px] border border-border bg-white transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-rotate-[20deg]" />
      <div className={cn("absolute inset-0 m-auto flex h-[32px] w-[32px] translate-x-[6.5px] translate-y-[4px] rotate-[15deg] items-center justify-center rounded-[9px] border border-border bg-white transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-y-[1px] group-hover:rotate-[10deg]", lifted && "-translate-y-[6px] rotate-0")}>
        <Icon
          size={16}
          strokeWidth={1.17}
          absoluteStrokeWidth
          className={cn("text-text", spin && "animate-spin", iconClassName)}
          style={spin ? { animationDuration: "1.4s" } : undefined}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Dropzone — generalized dashed drop area (Home's DropBox, parameterized).
// ---------------------------------------------------------------------------
export function Dropzone({ isDragging, onOpen, Icon, title, subtitle, dragTitle = "Drop to add", height = "h-[142px]" }) {
  const [over, setOver] = useState(false);
  return (
    <button
      type="button"
      onClick={onOpen}
      onDragEnter={() => setOver(true)}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOver(false);
      }}
      onDrop={() => setOver(false)}
      className={cn(
        "group flex w-full cursor-pointer touch-manipulation flex-col items-center justify-center gap-[10px] rounded-[12px] border border-dashed border-border bg-bg transition-[background-color,border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text/20",
        height,
        isDragging ? "border-text bg-bg-hover" : "hover:bg-bg-hover",
        over && "border-solid bg-bg-hover",
      )}
    >
      <StackIcon Icon={Icon} lifted={isDragging} />
      <div className="flex flex-col items-center justify-center">
        <p className="text-[14px] text-text">{isDragging ? dragTitle : title}</p>
        {subtitle && <p className="text-pretty px-[12px] text-[12px] leading-[16px] text-alt-text">{subtitle}</p>}
      </div>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Segmented — small equal-width toggle (e.g. "MB | %", quality presets).
// options: [{ id, label }]
// ---------------------------------------------------------------------------
export function Segmented({ options, value, onChange, className }) {
  const pillId = useId();
  return (
    <div className={cn("flex w-full items-center gap-[3px] rounded-[10px] border border-border bg-bg p-[3px]", className)}>
      {options.map((o) => {
        const isActive = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            onClick={() => onChange(o.id)}
            className={cn(
              "relative flex h-[28px] pointer-coarse:h-[36px] w-full cursor-pointer touch-manipulation select-none items-center justify-center rounded-[7px] text-[13px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text/20",
              isActive ? "text-text" : "text-alt-text hover:text-text",
            )}
            aria-pressed={isActive}
          >
            {isActive && <motion.span layoutId={pillId} transition={{ type: "spring", duration: 0.32, bounce: 0 }} className="absolute inset-0 rounded-[7px] bg-white shadow-sm" />}
            <span className="relative">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// ProgressBar — thin black-fill progress inside a bg track. value: 0..1
// ---------------------------------------------------------------------------
export function ProgressBar({ value, className }) {
  return (
    <div className={cn("h-[6px] w-full overflow-hidden rounded-full bg-border/60", className)}>
      <div
        className="h-full w-full rounded-full bg-text transition-transform duration-300 ease-out"
        style={{ transform: `translateX(${(Math.max(0, Math.min(1, value || 0)) - 1) * 100}%)` }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// FormatMenu — a compact searchable dropdown for choosing an output format.
// options: [{ value, label }]. Renders a trigger + popup list.
// ---------------------------------------------------------------------------
export function FormatMenu({ value, options, onChange, placeholder = "Format", disabled, ariaLabel }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [rect, setRect] = useState(null); // trigger position for the portal
  const triggerRef = useRef(null);
  const popupRef = useRef(null);

  // Measure the trigger so the portaled popup can sit right under it, and decide
  // whether to drop up when there isn't room below.
  const place = () => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    const width = Math.min(Math.max(r.width, options.some((option) => option.description) ? 280 : 168), window.innerWidth - 20);
    const left = Math.max(10, Math.min(r.left, window.innerWidth - width - 10));
    setRect({ left, top: r.bottom + 6, bottom: window.innerHeight - r.top + 6, width, openUp: below < 240 });
  };

  useLayoutEffect(() => {
    if (open) place();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (triggerRef.current?.contains(e.target) || popupRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    let frame = null;
    const reposition = (event) => {
      if (event?.type === "scroll" && popupRef.current?.contains(event.target)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    const onKey = (event) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", reposition, true);
    window.addEventListener("resize", reposition);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", reposition, true);
      window.removeEventListener("resize", reposition);
    };
  }, [open]);

  const selected = options.find((o) => o.value === value);
  const filtered = query
    ? options.filter((o) => String(o.label).toLowerCase().includes(query.toLowerCase()) || String(o.value).toLowerCase().includes(query.toLowerCase()))
    : options;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex h-[36px] w-full touch-manipulation items-center justify-between rounded-[10px] border border-border bg-white px-[10px] transition-[background-color,border-color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text/20",
          disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:bg-white-hover",
        )}
      >
        <span className={cn("min-w-0 truncate pr-[6px] text-[14px]", selected ? "text-text" : "text-alt-text")}>{selected ? selected.label : placeholder}</span>
        <ChevronDown size={15} strokeWidth={1.5} absoluteStrokeWidth className={cn("text-alt-text transition-transform duration-150", open && "rotate-180")} />
      </button>

      {createPortal(
        <AnimatePresence>
          {open && rect && (
            <motion.div
              ref={popupRef}
              initial={{ opacity: 0, scale: 0.96, y: rect.openUp ? 4 : -4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.1 } }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              style={{
                position: "fixed",
                left: rect.left,
                width: rect.width,
                ...(rect.openUp ? { bottom: rect.bottom } : { top: rect.top }),
                zIndex: 80,
                transformOrigin: rect.openUp ? "bottom left" : "top left",
              }}
              className="overflow-hidden rounded-[12px] border border-border bg-white shadow-xl"
            >
              {options.length > 6 && (
                <div className="flex items-center gap-[6px] border-b border-border px-[10px] py-[8px]">
                  <Search size={14} strokeWidth={1.5} absoluteStrokeWidth className="text-alt-text" />
                  <input
                    autoFocus={typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches}
                    autoComplete="off"
                    name="format-search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search…"
                    className="w-full bg-transparent text-[13px] text-text outline-none placeholder:text-dalt-text"
                  />
                </div>
              )}
              <div className="max-h-[224px] overflow-y-auto p-[5px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {filtered.length === 0 && <p className="px-[8px] py-[10px] text-[13px] text-alt-text">No match</p>}
                {filtered.map((o) => {
                  const isSel = o.value === value;
                  return (
                    <button
                      key={o.value}
                      type="button"
                      onClick={() => {
                        onChange(o.value);
                        setOpen(false);
                        setQuery("");
                      }}
                      className={cn(
                        "flex min-h-[34px] w-full cursor-pointer touch-manipulation items-center justify-between gap-[8px] rounded-[8px] px-[9px] py-[7px] text-left text-[14px] transition-[background-color,color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text/20",
                        isSel ? "bg-bg text-text" : "text-alt-text hover:bg-bg hover:text-text",
                      )}
                    >
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate">{o.label}</span>
                        {o.description && <span className="text-pretty text-[12px] leading-[15px] text-alt-text">{o.description}</span>}
                      </span>
                      {isSel && <Check size={15} strokeWidth={1.75} absoluteStrokeWidth className="shrink-0 text-text" />}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Settings — labelled controls that open under a row, two per line.
// ---------------------------------------------------------------------------
export function Settings({ children }) {
  return <div className="grid w-full grid-cols-2 gap-[6px] rounded-b-[11px] border-t border-border bg-bg p-[6px]">{children}</div>;
}

export function Setting({ label, wide = false, children }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-[3px]", wide && "col-span-2")}>
      <span className="px-[3px] text-[12px] leading-[16px] text-alt-text">{label}</span>
      {children}
    </div>
  );
}

export function SwitchRow({ label, on, onChange, Icon, iconClassName }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="press flex h-[36px] w-full items-center justify-between gap-[8px] rounded-[10px] border border-border bg-white px-[10px] hover:bg-white-hover"
    >
      <span className="flex min-w-0 items-center gap-[6px]">
        {Icon && <Icon size={14} strokeWidth={1.5} absoluteStrokeWidth className={cn("shrink-0 text-alt-text transition-colors duration-150", iconClassName)} />}
        <span className="truncate text-[14px] text-text">{label}</span>
      </span>
      <span className={cn("relative h-[16px] w-[28px] shrink-0 rounded-full transition-colors duration-150", on ? "bg-text" : "bg-dalt-text/70")}>
        <span className={cn("absolute left-[2px] top-[2px] h-[12px] w-[12px] rounded-full bg-white transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]", on && "translate-x-[12px]")} />
      </span>
    </button>
  );
}

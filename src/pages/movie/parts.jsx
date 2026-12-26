import { Children, memo, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Bookmark, BookmarkCheck, ChevronLeft, ChevronRight, Clapperboard, Film, House, Play, Search, Tv,
} from "lucide-react";
import { ImdbIcon, LetterboxdIcon, MetacriticIcon, SplatIcon, TomatoIcon } from "@/pages/movie/brandIcons";
import { posterUrl } from "@/lib/movieCatalog";
import { useScores } from "@/lib/movieScores";
import { EASE, useReveal } from "@/pages/movie/motion";
import { cn } from "@/lib/cn";

export const icon = { size: 18, strokeWidth: 1.75, "aria-hidden": true };

export const VIEWS = [
  { id: "all", label: "Home", Icon: House },
  { id: "movie", label: "Films", Icon: Clapperboard },
  { id: "tv", label: "Series", Icon: Tv },
  { id: "list", label: "My list", Icon: Bookmark },
];

export function progressRatio(progress) {
  const duration = Number(progress?.duration) || 0;
  return duration > 0 ? Math.max(0, Math.min(1, (Number(progress?.watched) || 0) / duration)) : 0;
}

// Metacritic's own bands: green from 61, yellow from 40, red below.
const metaBand = (score) => (score >= 61 ? "is-good" : score >= 40 ? "is-mixed" : "is-bad");

// Each rating opens that title on its own site. Inside a button, where a link
// cannot live, "plain" keeps them as text.
function Score({ href, className, title, label, children }) {
  if (!href) return <span role="img" className={className} title={title} aria-label={label}>{children}</span>;
  return <a className={className} href={href} target="_blank" rel="noreferrer" title={`Open on ${title}`} aria-label={`${label}, opens ${title}`}>{children}</a>;
}

export function Scores({ media, className, plain = false }) {
  const { tomatometer, metascore, tomatoesPage, metacriticPage } = useScores(media.id);
  const imdb = Number(media.rating) || 0;
  if (!imdb && tomatometer == null && metascore == null) return null;
  const fresh = tomatometer >= 60;
  const name = encodeURIComponent(media.title || "");
  const link = (page) => (plain ? undefined : page);
  return (
    <span className={cn("af-scores", className)}>
      {imdb > 0 && (
        <Score href={link(/^tt\d+$/.test(media.id) ? `https://www.imdb.com/title/${media.id}/` : undefined)} title="IMDb" label={`IMDb ${imdb.toFixed(1)} out of 10`}><ImdbIcon className="is-imdb" />{imdb.toFixed(1)}</Score>
      )}
      {tomatometer != null && (
        <Score href={link(tomatoesPage || `https://www.rottentomatoes.com/search?search=${name}`)} title="Rotten Tomatoes" label={`Rotten Tomatoes ${tomatometer} percent, ${fresh ? "fresh" : "rotten"}`}>{fresh ? <TomatoIcon className="is-fresh" /> : <SplatIcon className="is-rotten" />}{tomatometer}%</Score>
      )}
      {metascore != null && (
        <Score href={link(metacriticPage || `https://www.metacritic.com/search/${name}/`)} className="af-scores__meta" title="Metacritic" label={`Metacritic ${metascore} out of 100`}><MetacriticIcon className={metaBand(metascore)} />{metascore}</Score>
      )}
    </span>
  );
}

// Fades a picture in once, when it arrives. A style sheet animation would play
// again every time the catalogue is shown after a film.
const arrive = ({ currentTarget: node }) => {
  if (node.dataset.loaded === node.currentSrc) return;
  node.dataset.loaded = node.currentSrc;
  node.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 800, easing: "ease-out" });
};

export function Artwork({ src, type, eager = false, sizes, srcSet, className }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const Icon = type === "tv" ? Tv : Film;
  if (!src || failed) return <div className={cn("af-art af-art--empty", className)}><Icon size={26} strokeWidth={1.25} aria-hidden="true" /></div>;
  return (
    <img
      onLoad={arrive}
      className={cn("af-art", className)}
      src={src}
      srcSet={srcSet}
      sizes={sizes}
      alt=""
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : "auto"}
      decoding="async"
      draggable="false"
      onError={() => setFailed(true)}
    />
  );
}

export function Poster({ media, eager, sizes = "(max-width: 720px) 31vw, 210px" }) {
  const small = posterUrl(media.image, "small");
  const medium = posterUrl(media.image, "medium");
  return <Artwork src={small} srcSet={small !== medium ? `${small} 300w, ${medium} 500w` : undefined} sizes={sizes} type={media.mediaType} eager={eager} />;
}

// Some title art is black and would vanish on this page, so it is drawn white.
function isDark(image) {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 24;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.drawImage(image, 0, 0, 64, 24);
    const { data } = context.getImageData(0, 0, 64, 24);
    let light = 0;
    let weight = 0;
    for (let index = 0; index < data.length; index += 4) {
      const alpha = data[index + 3];
      light += (data[index] * 0.21 + data[index + 1] * 0.72 + data[index + 2] * 0.07) * alpha;
      weight += alpha;
    }
    return weight > 0 && light / weight < 48;
  } catch {
    return false;
  }
}

// True once a logo can be drawn whole. The words around it wait for this, so a
// title always arrives as one piece. If the logo takes too long the plain name is
// used instead, and stays: a late logo never replaces words already on screen.
const drawnLogos = new Set();
const lateLogos = new Set();
const LOGO_PATIENCE = 4000;
export function useLogoReady(logo) {
  const [ready, setReady] = useState("");
  const known = !logo || drawnLogos.has(logo);
  useEffect(() => {
    if (known) return undefined;
    let current = true;
    lateLogos.delete(logo);
    const done = () => { if (current) setReady(logo); };
    const giveUp = () => { if (!drawnLogos.has(logo)) lateLogos.add(logo); done(); };
    // Safari refuses the readable kind when it has a plain copy, so try both.
    const draw = (readable) => {
      const image = new Image();
      image.fetchPriority = "high";
      if (readable) image.crossOrigin = "anonymous";
      image.src = logo;
      return image.decode();
    };
    draw(true).catch(() => draw(false)).then(() => { if (!lateLogos.has(logo)) drawnLogos.add(logo); done(); }, giveUp);
    const timer = window.setTimeout(giveUp, LOGO_PATIENCE);
    return () => { current = false; window.clearTimeout(timer); };
  }, [known, logo]);
  return known || ready === logo;
}

export function TitleArt({ media, as: Tag = "h1", className }) {
  const [dark, setDark] = useState(false);
  // Reading the pixels needs CORS. A cached copy without it is still shown.
  const [mode, setMode] = useState("cors");
  // Safari can load a cached logo before effects run, so this names the logo.
  const [loaded, setLoaded] = useState("");
  const ready = Boolean(media.logo) && loaded === media.logo;
  useEffect(() => setMode("cors"), [media.logo]);
  const showLogo = media.logo && mode !== "failed" && !lateLogos.has(media.logo);
  return (
    <Tag className={cn("af-title", showLogo && "has-logo", showLogo && ready && "is-ready", className)}>
      {showLogo ? <img key={mode} className={cn(ready && dark && "is-dark")} src={media.logo} crossOrigin={mode === "cors" ? "anonymous" : undefined} alt={media.title} onLoad={(event) => { const image = event.currentTarget; const show = () => { setDark(isDark(image)); setLoaded(media.logo); }; image.decode().then(show, show); }} onError={() => setMode(mode === "cors" ? "plain" : "failed")} draggable="false" /> : media.title}
    </Tag>
  );
}

// Letterboxd only catalogues films, so series have no button.
export function LetterboxdLink({ media, compact = false }) {
  if (media.mediaType !== "movie" || !/^tt\d+$/.test(media.id)) return null;
  return (
    <a className={compact ? "af-icon-button af-card__out" : "af-button"} href={`https://letterboxd.com/imdb/${media.id}/`} target="_blank" rel="noreferrer" title="Open on Letterboxd" aria-label={compact ? `Open ${media.title} on Letterboxd` : undefined}>
      <LetterboxdIcon size={compact ? 22 : 26} />{!compact && "Letterboxd"}
    </a>
  );
}

export function SaveButton({ saved, onToggle, title, compact = false }) {
  const Icon = saved ? BookmarkCheck : Bookmark;
  const label = saved ? `Remove ${title} from My list` : `Save ${title} to My list`;
  return (
    <button type="button" className={cn(compact ? "af-icon-button" : "af-button", saved && "is-on")} aria-pressed={saved} aria-label={label} title={saved ? "In My list" : "Save to My list"} onClick={onToggle}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={saved ? "saved" : "open"} className="af-swap" initial={{ opacity: 0, scale: 0.4, filter: "blur(4px)" }} animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }} exit={{ opacity: 0, scale: 0.4, filter: "blur(4px)" }} transition={{ duration: 0.28, ease: EASE }}><Icon {...icon} /></motion.span>
      </AnimatePresence>
      {!compact && <span>{saved ? "Saved" : "My list"}</span>}
    </button>
  );
}

function tilt(event) {
  if (event.pointerType !== "mouse") return;
  const node = event.currentTarget;
  const rect = node.getBoundingClientRect();
  node.style.setProperty("--rx", `${(0.5 - (event.clientY - rect.top) / rect.height) * 9}deg`);
  node.style.setProperty("--ry", `${((event.clientX - rect.left) / rect.width - 0.5) * 9}deg`);
}

function settle(event) {
  event.currentTarget.style.removeProperty("--rx");
  event.currentTarget.style.removeProperty("--ry");
}

export const PosterCard = memo(function PosterCard({ media, progress, saved, onSelect, onToggleSave, onPreview, eager, note }) {
  const watched = progressRatio(progress);
  const kind = media.mediaType === "tv" ? "Series" : "Film";
  const ref = useReveal();
  return (
    <article ref={ref} className="af-card" onPointerMove={tilt} onPointerLeave={settle} onPointerEnter={() => onPreview?.(media)}>
      <div className="af-card__frame" style={{ "--poster": `url("${posterUrl(media.image, "small")}")` }}>
        <button type="button" className="af-card__open" onClick={() => onSelect(media)} aria-label={`Play ${media.title}`}>
          <Poster media={media} eager={eager} />
          <span className="af-card__play" aria-hidden="true"><Play size={18} fill="currentColor" strokeWidth={0} /></span>
          {watched > 0 && <span className="af-progress"><i style={{ transform: `scaleX(${watched})` }} /></span>}
        </button>
        {onToggleSave ? <SaveButton compact saved={saved} title={media.title} onToggle={() => onToggleSave(media)} /> : <LetterboxdLink compact media={media} />}
      </div>
      <div className="af-card__copy">
        <h3 title={media.title}>{media.title}</h3>
        {note !== "" && <p className="af-card__note">{note || [media.year, kind].filter(Boolean).join(" · ")}</p>}
        <Scores media={media} />
      </div>
    </article>
  );
});

export function Rail({ label, className, children }) {
  const ref = useRef(null);
  const [edges, setEdges] = useState({ start: true, end: false });
  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const update = () => setEdges((current) => {
      const next = { start: node.scrollLeft < 8, end: node.scrollLeft + node.clientWidth > node.scrollWidth - 8 };
      return next.start === current.start && next.end === current.end ? current : next;
    });
    update();
    node.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => { node.removeEventListener("scroll", update); observer.disconnect(); };
  }, [Children.count(children)]);
  const move = (direction) => ref.current?.scrollBy({ left: direction * ref.current.clientWidth * 0.82, behavior: "smooth" });
  return (
    <div className={cn("af-rail", className)}>
      <div ref={ref} className="af-rail__track" role="list" aria-label={label}>{children}</div>
      <button type="button" className="af-rail__arrow is-left" hidden={edges.start} onClick={() => move(-1)} aria-label={`Scroll ${label} back`}><ChevronLeft {...icon} /></button>
      <button type="button" className="af-rail__arrow is-right" hidden={edges.end} onClick={() => move(1)} aria-label={`Scroll ${label} forward`}><ChevronRight {...icon} /></button>
    </div>
  );
}

export function Header({ views, view, onView, onSearch, onHome, scrolled }) {
  return (
    <>
    <div className={cn("af-topblur", scrolled && "is-on")} aria-hidden="true"><i /><i /><i /></div>
    <header className="af-header">
      <div className="af-header__inner">
        <button type="button" onClick={onHome} className="af-wordmark" aria-label="AFilm home">AFilm</button>
        <nav aria-label="Browse" className="af-header__nav">
          {views.map(({ id, label, Icon }) => (
            <button key={id} type="button" onClick={() => onView(id)} aria-current={view === id ? "page" : undefined}>
              {view === id && <motion.i layoutId="af-nav" className="af-header__pill" transition={{ type: "spring", bounce: 0.16, duration: 0.5 }} />}
              <Icon size={16} strokeWidth={1.75} aria-hidden="true" />{label}
            </button>
          ))}
        </nav>
        <button type="button" onClick={onSearch} className="af-header__search" aria-label="Search" aria-keyshortcuts="Meta+K Control+K">
          <Search {...icon} /><span>Search</span><kbd>⌘K</kbd>
        </button>
      </div>
    </header>
    </>
  );
}

export function Dock({ views, view, onView, onSearch }) {
  return (
    <nav className="af-dock" aria-label="Browse">
      {views.map(({ id, label, Icon }) => (
        <button key={id} type="button" onClick={() => onView(id)} aria-current={view === id ? "page" : undefined}><Icon size={21} strokeWidth={1.75} aria-hidden="true" /><span>{label}</span></button>
      ))}
      <button type="button" onClick={onSearch}><Search size={21} strokeWidth={1.75} aria-hidden="true" /><span>Search</span></button>
    </nav>
  );
}

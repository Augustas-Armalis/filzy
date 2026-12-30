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
// A score that does not exist yet is a dimmed icon and a dash.
function Score({ href, className, title, label, children }) {
  if (!href) return <span role="img" className={className} title={title} aria-label={label}>{children}</span>;
  return <a className={className} href={href} target="_blank" rel="noreferrer" title={`Open on ${title}`} aria-label={`${label}, opens ${title}`}>{children}</a>;
}

export function Scores({ media, className, plain = false }) {
  const { tomatometer, metascore, tomatoesPage, metacriticPage, known } = useScores(media.id);
  const imdb = Number(media.rating) || 0;
  const missing = known && !plain;
  const empty = !imdb && tomatometer == null && metascore == null;
  if (empty && !missing) return null;
  if (empty && Date.parse(media.released || "") > Date.now()) return <span className={cn("af-scores is-soon", className)}>Coming soon</span>;
  const fresh = tomatometer >= 60;
  const name = encodeURIComponent(media.title || "");
  const link = (page) => (plain ? undefined : page);
  return (
    <span className={cn("af-scores", className)}>
      {imdb > 0 && (
        <Score href={link(/^tt\d+$/.test(media.id) ? `https://www.imdb.com/title/${media.id}/` : undefined)} title="IMDb" label={`IMDb ${imdb.toFixed(1)} out of 10`}><ImdbIcon className="is-imdb" />{imdb.toFixed(1)}</Score>
      )}
      {!imdb && missing && <Score href={`https://www.imdb.com/title/${media.id}/`} className="is-none" title="IMDb" label="No IMDb score yet"><ImdbIcon />–</Score>}
      {tomatometer != null && (
        <Score href={link(tomatoesPage || `https://www.rottentomatoes.com/search?search=${name}`)} title="Rotten Tomatoes" label={`Rotten Tomatoes ${tomatometer} percent, ${fresh ? "fresh" : "rotten"}`}>{fresh ? <TomatoIcon className="is-fresh" /> : <SplatIcon className="is-rotten" />}{tomatometer}%</Score>
      )}
      {tomatometer == null && missing && <Score href={tomatoesPage || `https://www.rottentomatoes.com/search?search=${name}`} className="is-none" title="Rotten Tomatoes" label="No Rotten Tomatoes score here yet"><TomatoIcon />–</Score>}
      {metascore != null && (
        <Score href={link(metacriticPage || `https://www.metacritic.com/search/${name}/`)} className="af-scores__meta" title="Metacritic" label={`Metacritic ${metascore} out of 100`}><MetacriticIcon className={metaBand(metascore)} />{metascore}</Score>
      )}
      {metascore == null && missing && <Score href={metacriticPage || `https://www.metacritic.com/search/${name}/`} className="af-scores__meta is-none" title="Metacritic" label="No Metacritic score here yet"><MetacriticIcon />–</Score>}
    </span>
  );
}

// Fades a picture in once, when it arrives. A style sheet animation would play
// again every time the catalogue is shown after a film.
export const arrive = ({ currentTarget: node }) => {
  if (node.dataset.loaded === node.currentSrc) return;
  node.dataset.loaded = node.currentSrc;
  node.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 800, easing: "ease-out" });
};

// True once a picture can be drawn whole, so it never appears line by line. One
// that is already in memory is ready at once.
export function useWhole(url) {
  const [whole, setWhole] = useState(() => { if (!url) return ""; const image = new Image(); image.src = url; return image.complete ? url : ""; });
  useEffect(() => {
    if (!url) return undefined;
    let current = true;
    const image = new Image();
    image.src = url;
    image.decode().then(() => { if (current) setWhole(url); }, () => {});
    return () => { current = false; };
  }, [url]);
  return Boolean(url) && whole === url;
}

// A picture that is already in memory may never report loading.
export const seen = (node) => { if (node?.complete && node.naturalWidth > 120) node.dataset.loaded = node.currentSrc; };

export function Artwork({ src, type, eager = false, sizes, srcSet, className }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const Icon = type === "tv" ? Tv : Film;
  if (!src || failed) return <div className={cn("af-art af-art--empty", className)}><Icon size={26} strokeWidth={1.25} aria-hidden="true" /></div>;
  return (
    <img
      ref={seen}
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
  const [sides, setSides] = useState(undefined);
  // Reading the pixels needs CORS. A cached copy without it is still shown.
  const [mode, setMode] = useState("cors");
  // Safari can load a cached logo before effects run, so this names the logo.
  const [loaded, setLoaded] = useState("");
  const ready = Boolean(media.logo) && loaded === media.logo;
  useEffect(() => setMode("cors"), [media.logo]);
  const showLogo = media.logo && mode !== "failed" && !lateLogos.has(media.logo);
  return (
    <Tag className={cn("af-title", showLogo && "has-logo", showLogo && ready && "is-ready", className)}>
      {showLogo ? <img key={mode} className={cn(ready && dark && "is-dark")} style={ready ? sides : undefined} src={media.logo} crossOrigin={mode === "cors" ? "anonymous" : undefined} alt={media.title} onLoad={(event) => { const image = event.currentTarget; const show = () => { setDark(isDark(image)); setSides(emptySides(image)); setLoaded(media.logo); }; image.decode().then(show, show); }} onError={() => setMode(mode === "cors" ? "plain" : "failed")} draggable="false" /> : media.title}
    </Tag>
  );
}

// Many logos carry empty space at the sides, which pushes them off the edge the
// text sits on. Returns how much, as shares of the width.
function emptySides(image) {
  try {
    const [w, h] = [160, 48];
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.drawImage(image, 0, 0, w, h);
    const { data } = context.getImageData(0, 0, w, h);
    const inked = Array.from({ length: w }, (_, x) => x).filter((x) => { for (let y = 0; y < h; y += 1) if (data[(y * w + x) * 4 + 3] > 70) return true; return false; });
    return inked.length ? { "--left": inked[0] / w, "--right": 1 - (inked.at(-1) + 1) / w } : undefined;
  } catch {
    return undefined;
  }
}

// Letterboxd only catalogues films. A series card shows the icon dimmed.
export function LetterboxdLink({ media, compact = false }) {
  if (media.mediaType !== "movie" && compact) return <span role="img" className="af-icon-button af-card__out is-none" title="Letterboxd only has films" aria-label="Letterboxd only has films"><LetterboxdIcon size={22} /></span>;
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

// Cards slide under the mouse while the page scrolls. Only one it stays on
// loads the film's details.
const REST = 140;
let resting = 0;
function rest(run) {
  window.clearTimeout(resting);
  resting = window.setTimeout(run, REST);
}

function tilt(event) {
  if (event.pointerType !== "mouse") return;
  const node = event.currentTarget;
  const rect = node.getBoundingClientRect();
  node.style.setProperty("--rx", `${(0.5 - (event.clientY - rect.top) / rect.height) * 9}deg`);
  node.style.setProperty("--ry", `${((event.clientX - rect.left) / rect.width - 0.5) * 9}deg`);
}

function settle(event) {
  window.clearTimeout(resting);
  event.currentTarget.style.removeProperty("--rx");
  event.currentTarget.style.removeProperty("--ry");
}

export const PosterCard = memo(function PosterCard({ media, progress, saved, onSelect, onToggleSave, onPreview, eager, note }) {
  const watched = progressRatio(progress);
  const kind = media.mediaType === "tv" ? "Series" : "Film";
  const ref = useReveal();
  return (
    <article ref={ref} className="af-card" style={{ "--poster": `url("${posterUrl(media.image, "small")}")` }} onPointerMove={tilt} onPointerLeave={settle} onPointerEnter={() => rest(() => onPreview?.(media))}>
      <div className="af-card__frame">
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

// Drawn, not typed: the A sweeps into the F, the m sweeps out, and no font can arrive late.
export function Wordmark() {
  return (
    <svg className="af-wordmark" viewBox="0 0 2382 726" fill="currentColor" aria-hidden="true">
      <path d="M521 549Q566 696 615 696Q629 696 641 689V710Q616 719 570 719Q500 719 447 664Q394 610 361 505L350 470H158L116 608Q107 636 117 646L161 689V710H0V689L72 643Q86 635 95 608L242 123L201 10L306 31Q333 37 353 55Q373 73 381 99L521 549ZM345 449 255 152 164 449H345ZM591 689 629 643Q641 627 641 608V113Q641 91 629 77L591 29V10H1016L1033 185H1013L929 47Q919 29 899 29H781V322H876Q902 322 912 310L959 252H979V412H959L915 355Q906 342 876 342H781V608Q781 628 793 643L831 689V710H591V689ZM1208 646 1245 690V710H1015V690L1053 643Q1065 628 1065 608V343Q1065 321 1053 307L1015 260V240L1175 210H1195V608Q1195 632 1208 646ZM1120 160Q1099 160 1080 149Q1062 138 1051 120Q1040 101 1040 80Q1040 47 1064 24Q1087 0 1120 0Q1153 0 1176 24Q1200 47 1200 80Q1200 113 1176 136Q1153 160 1120 160ZM1430 646 1467 690V710H1237V690L1275 643Q1287 628 1287 608V143Q1287 121 1275 107L1237 60V40L1397 10H1417V608Q1417 632 1430 646ZM2208 560Q2210 650 2280 666Q2326 676 2372 636L2382 648Q2320 724 2228 724Q2078 724 2078 560V393Q2078 322 2072 289Q2065 256 2043 256Q2020 256 1981 313L1929 391V608Q1929 633 1942 646L1979 690V710H1749V690L1787 643Q1799 627 1799 608V393Q1799 322 1793 289Q1787 256 1764 256Q1750 256 1736 270Q1722 284 1702 313L1650 391V608Q1650 632 1663 646L1700 690V710H1470V690L1508 643Q1520 628 1520 608V343Q1520 321 1508 307L1470 260V240L1630 210H1650V355L1703 274Q1732 230 1760 215Q1787 200 1820 200Q1875 200 1902 236Q1929 272 1929 354V355L1982 274Q2011 230 2039 215Q2067 200 2099 200Q2121 200 2138 206Q2155 211 2168 222Q2182 234 2190 252Q2199 270 2204 296Q2208 321 2208 354V560Z" />
    </svg>
  );
}

export function Header({ views, view, onView, onSearch, onHome, scrolled }) {
  return (
    <>
    <div className={cn("af-topblur", scrolled && "is-on")} aria-hidden="true"><i /><i /></div>
    <header className="af-header">
      <div className="af-header__inner">
        <button type="button" onClick={onHome} className="af-home" aria-label="AFilm home"><Wordmark /></button>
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

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownUp, Bookmark, CalendarDays, Camera, Compass, Drama, Eye, Fingerprint, Flame, Ghost, Heart, Landmark, Laugh, LayoutGrid,
  Download, LoaderCircle, Palette, Play, RefreshCw, Rocket, Siren, Sun, Swords, Trophy, Users, WandSparkles, X,
} from "lucide-react";
import { backdropUrl, fetchFeed, GENRES, isReleased, mediaKey, SORTS, uniqueMedia } from "@/lib/movieCatalog";
import { getScores, requestScore, useScoresVersion } from "@/lib/movieScores";
import { animate, AnimatePresence, motion, useMotionValue, useTransform } from "framer-motion";
import { EASE, lift, rise, SOFT, stagger } from "@/pages/movie/motion";
import { Reveal } from "@/pages/movie/Reveal";
import { Artwork, icon, PosterCard, progressRatio, Rail, LetterboxdLink, Scores, TitleArt, useLogoReady } from "@/pages/movie/parts";
import { LetterboxdIcon, TomatoIcon } from "@/pages/movie/brandIcons";
import { letterboxdCsv } from "@/lib/movieLibrary";
import { cn } from "@/lib/cn";

const GENRE_ICONS = {
  Action: Flame, Adventure: Compass, Animation: Palette, Comedy: Laugh, Crime: Fingerprint, Documentary: Camera,
  Drama, Family: Users, Fantasy: WandSparkles, History: Landmark, Horror: Ghost, Mystery: Eye, Romance: Heart,
  "Sci-Fi": Rocket, Sport: Trophy, Thriller: Siren, War: Swords, Western: Sun,
};
const HERO_SECONDS = 9;
const FRESH_SCORE = 75;
const dayFormat = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });

function timeLeft(seconds) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes < 60 ? `${minutes}m left` : `${Math.floor(minutes / 60)}h ${minutes % 60}m left`;
}

function sinceLabel(released) {
  const days = Math.floor((Date.now() - Date.parse(released)) / 86_400_000);
  if (days < 1) return "Out today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  const weeks = Math.floor(days / 7);
  if (days < 30) return `${weeks} week${weeks > 1 ? "s" : ""} ago`;
  const months = Math.floor(days / 30);
  return `${months} month${months > 1 ? "s" : ""} ago`;
}

export function Hero({ items, paused, onSelect }) {
  const [index, setIndex] = useState(0);
  const media = items[index % Math.max(1, items.length)];
  useEffect(() => setIndex(0), [items[0]?.id]);
  useEffect(() => {
    if (paused || items.length < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    const timer = window.setTimeout(() => setIndex((current) => (current + 1) % items.length), HERO_SECONDS * 1000);
    return () => window.clearTimeout(timer);
  }, [index, items.length, paused]);
  // The next title is fetched early, so its logo is never seen loading.
  const titleReady = useLogoReady(media?.logo);
  const upcoming = items[(index + 1) % Math.max(1, items.length)];
  useEffect(() => {
    if (!upcoming) return undefined;
    const timer = window.setTimeout(() => {
      [upcoming.logo, backdropUrl(upcoming.background)].filter(Boolean).forEach((src, order) => {
        const image = new Image();
        if (order === 0) image.crossOrigin = "anonymous";
        image.src = src;
      });
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [upcoming?.id]);
  // The artwork and title follow the finger, then settle on a spring.
  const x = useMotionValue(0);
  const artX = useTransform(x, (value) => value * 0.35);
  const pan = (event, { offset }) => {
    if (event.pointerType === "mouse" || Math.abs(offset.y) > Math.abs(offset.x)) return;
    x.set(offset.x * 0.55);
  };
  const release = (event, { offset, velocity }) => {
    if (event.pointerType === "mouse") return;
    const sideways = Math.abs(offset.x) > Math.abs(offset.y) * 1.2;
    if (sideways && event.type !== "pointercancel" && (Math.abs(offset.x) > 60 || Math.abs(velocity.x) > 420)) {
      setIndex((current) => (current + (offset.x < 0 ? 1 : items.length - 1)) % items.length);
    }
    animate(x, 0, { type: "spring", bounce: 0.12, duration: 0.55 });
  };
  if (!media) return <section className="af-hero" aria-hidden="true" />;
  return (
    <motion.section
      className="af-hero"
      aria-label="Featured"
      onPan={pan}
      onPanEnd={release}
    >
      <motion.div className="af-hero__slide" style={{ x: artX }}>
      <AnimatePresence initial={false}>
        <motion.div key={media.id} className="af-hero__art" style={{ backgroundImage: `url("${backdropUrl(media.background)}")` }} initial={{ opacity: 0, transform: "scale(1.09)" }} animate={{ opacity: 1, transform: "scale(1)" }} exit={{ opacity: 0 }} transition={{ duration: 1.6, ease: SOFT, transform: { duration: 9, ease: [0.2, 0.5, 0.3, 1] } }}><Artwork src={media.background || media.image} type={media.mediaType} eager /></motion.div>
      </AnimatePresence>
      </motion.div>
      <div className="af-hero__shade" aria-hidden="true" />
      <div className="af-hero__inner">
        <motion.div className="af-hero__lead" style={{ x }}>
        <AnimatePresence mode="wait">
        <motion.div key={media.id} className="af-hero__copy" variants={stagger} initial="hidden" animate={titleReady ? "shown" : "hidden"} exit="gone">
          <motion.div variants={lift}><TitleArt media={media} /></motion.div>
          <motion.div variants={rise} className="af-meta">
            <Scores media={media} />
            {[media.year, media.mediaType === "tv" ? "Series" : media.runtime, ...(media.genres || []).slice(0, 2)].filter(Boolean).map((item) => <span key={item}>{item}</span>)}
          </motion.div>
          {media.detail && <motion.p variants={rise}>{media.detail}</motion.p>}
          <motion.div variants={rise} className="af-hero__actions">
            <button type="button" className="af-button is-primary" onClick={() => onSelect(media)}><Play size={16} fill="currentColor" strokeWidth={0} aria-hidden="true" />Play</button>
            <LetterboxdLink media={media} />
          </motion.div>
        </motion.div>
        </AnimatePresence>
        </motion.div>
        <Reveal className="af-hero__picker" role="group" aria-label="Featured titles">
          {items.map((item, itemIndex) => (
            <button key={item.id} type="button" onClick={() => setIndex(itemIndex)} aria-label={`Show ${item.title}`} aria-current={itemIndex === index}>
              <Artwork src={backdropUrl(item.background)} type={item.mediaType} />
              <i key={itemIndex === index ? "on" : "off"} style={{ animationDuration: `${HERO_SECONDS}s`, animationPlayState: paused ? "paused" : "running" }} />
            </button>
          ))}
        </Reveal>
      </div>
    </motion.section>
  );
}

export function ContinueRail({ items, onSelect, onRemove }) {
  if (!items.length) return null;
  return (
    <section className="af-section">
      <Reveal as="h2">Continue watching</Reveal>
      <Rail label="Continue watching" className="af-rail--wide">
        {items.map((item) => {
          const left = Math.max(0, (item.progress?.duration || 0) - (item.progress?.watched || 0));
          return (
            <Reveal key={mediaKey(item)} role="listitem" className="af-resume">
              <button type="button" className="af-resume__open" onClick={() => onSelect(item)} aria-label={`Resume ${item.title}`}>
                <Artwork src={backdropUrl(item.background) || item.image} type={item.mediaType} />
                <span className="af-card__play" aria-hidden="true"><Play size={18} fill="currentColor" strokeWidth={0} /></span>
                <span className="af-progress"><i style={{ transform: `scaleX(${progressRatio(item.progress)})` }} /></span>
              </button>
              <button type="button" className="af-icon-button" onClick={() => onRemove(item)} aria-label={`Remove ${item.title} from Continue watching`} title="Remove"><X {...icon} /></button>
              <h3>{item.title}</h3>
              <p>{[item.mediaType === "tv" && `S${item.season || 1} E${item.episode || 1}`, timeLeft(left)].filter(Boolean).join(" · ")}</p>
            </Reveal>
          );
        })}
      </Rail>
    </section>
  );
}

export function ReleaseTimeline({ items, loading, cardProps }) {
  if (!items.length && !loading) return null;
  let previous = "";
  return (
    <section className="af-section af-timeline">
      <Reveal as="h2">New releases</Reveal>
      <Rail label="New releases">
        {items.length ? items.map((item, index) => {
          const day = dayFormat.format(new Date(item.released));
          const first = day !== previous;
          previous = day;
          return (
            <div key={item.id} role="listitem" className={cn("af-timeline__item", first && "is-first")}>
              <Reveal className="af-timeline__date" aria-hidden={!first}><b>{first ? day : ""}</b><span>{first ? sinceLabel(item.released) : ""}</span><i /></Reveal>
              <PosterCard media={item} eager={index < 7} note="" {...cardProps(item)} />
            </div>
          );
        }) : <Skeletons count={8} />}
      </Rail>
    </section>
  );
}

function Skeletons({ count }) {
  return Array.from({ length: count }, (_, index) => <div key={index} className="af-skeleton" aria-hidden="true"><i /><b /><span /></div>);
}

const YEARS = Array.from({ length: new Date().getFullYear() - 1979 }, (_, index) => new Date().getFullYear() - index).filter((year) => year >= 1997);

export function Browse({ view, seed, active, cardProps, onTrack }) {
  const [filters, setFilters] = useState({ sort: "popular", genre: "", year: "", fresh: false });
  const [feed, setFeed] = useState({ items: seed, page: 0, hasMore: true, status: seed.length ? "ready" : "loading" });
  const sentinel = useRef(null);
  const request = useRef(0);
  const scoresVersion = useScoresVersion();
  const { sort, genre, year, fresh } = filters;

  const load = useCallback(async (page) => {
    const ticket = ++request.current;
    setFeed((current) => ({ ...current, status: page ? "more" : "loading" }));
    try {
      const result = await fetchFeed({ view, sort, genre, year, page });
      if (ticket !== request.current) return;
      setFeed((current) => ({
        items: page ? uniqueMedia([...current.items, ...result.items]) : result.items,
        page,
        hasMore: result.hasMore,
        status: "ready",
      }));
    } catch {
      if (ticket === request.current) setFeed((current) => ({ ...current, status: "error" }));
    }
  }, [genre, sort, view, year]);

  // Closing a film shows the catalogue as it was left. Only new filters load it again.
  const loaded = useRef(null);
  useEffect(() => {
    if (!active || loaded.current === load) return;
    loaded.current = load;
    load(0);
  }, [active, load]);

  const shown = useMemo(() => {
    const pool = feed.items.filter((item) => (view === "all" || item.mediaType === view) && isReleased(item));
    if (!fresh) return pool;
    pool.forEach((item) => requestScore(item.id));
    return pool.filter((item) => (getScores(item.id).tomatometer ?? 0) >= FRESH_SCORE);
  }, [feed.items, fresh, scoresVersion, view]);

  useEffect(() => {
    const node = sentinel.current;
    if (!node || !active || feed.status !== "ready" || !feed.hasMore) return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      onTrack("catalog_load_more", { page: feed.page + 1, loaded: feed.items.length });
      load(feed.page + 1);
    }, { rootMargin: "900px 0px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [active, feed, load, onTrack, shown.length]);

  const change = (patch) => {
    onTrack("catalog_filter", { view, ...filters, ...patch });
    setFilters((current) => ({ ...current, ...patch }));
  };
  const filtered = sort !== "popular" || genre || year || fresh;
  const loading = feed.status === "loading";

  return (
    <section className="af-section af-browse" id="browse">
      <Reveal as="h2">{genre ? [genre, view === "tv" ? "series" : view === "movie" ? "films" : ""].join(" ").trim() : view === "tv" ? "All series" : view === "movie" ? "All films" : "Everything"}</Reveal>
      <Reveal className="af-filters">
        <div className="af-chips" role="group" aria-label="Genre">
          <button type="button" aria-pressed={!genre} onClick={() => change({ genre: "" })}><LayoutGrid size={16} strokeWidth={1.75} aria-hidden="true" />All</button>
          {GENRES.map((name) => {
            const Icon = GENRE_ICONS[name];
            return <button key={name} type="button" aria-pressed={genre === name} onClick={() => change({ genre: genre === name ? "" : name })}><Icon size={16} strokeWidth={1.75} aria-hidden="true" />{name}</button>;
          })}
        </div>
        <div className="af-filters__side">
          <button type="button" className="af-toggle" aria-pressed={fresh} onClick={() => change({ fresh: !fresh })} title={`Rotten Tomatoes ${FRESH_SCORE}% and up`}><TomatoIcon size={14} />{FRESH_SCORE}%+</button>
          <label className={cn("af-select", year && "is-on")}><CalendarDays size={16} strokeWidth={1.75} aria-hidden="true" /><span>{year || "Year"}</span>
            <select value={year} onChange={(event) => change({ year: event.target.value })} aria-label="Year"><option value="">Any year</option>{YEARS.map((value) => <option key={value} value={value}>{value}</option>)}</select>
          </label>
          <label className={cn("af-select", sort !== "popular" && "is-on")}><ArrowDownUp size={16} strokeWidth={1.75} aria-hidden="true" /><span>{SORTS.find((item) => item.id === sort).label}</span>
            <select value={sort} onChange={(event) => change({ sort: event.target.value })} aria-label="Sort by">{SORTS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select>
          </label>
        </div>
      </Reveal>
      <div className={cn("af-grid", loading && shown.length > 0 && "is-refreshing")} aria-busy={loading}>
        {shown.map((media, index) => <PosterCard key={mediaKey(media)} media={media} eager={index < 6} {...cardProps(media)} />)}
        {((loading && !shown.length) || feed.status === "more") && <Skeletons count={loading ? 18 : 6} />}
      </div>
      {feed.status === "error" && (
        <div className="af-empty"><p>The catalog didn't load.</p><button type="button" className="af-button" onClick={() => load(shown.length ? feed.page + 1 : 0)}><RefreshCw {...icon} />Try again</button></div>
      )}
      {feed.status === "ready" && !shown.length && !feed.hasMore && (
        <div className="af-empty"><p>Nothing matches these filters.</p>{filtered && <button type="button" className="af-button" onClick={() => change({ sort: "popular", genre: "", year: "", fresh: false })}><X {...icon} />Clear filters</button>}</div>
      )}
      <div ref={sentinel} className="af-sentinel">{feed.status === "ready" && feed.hasMore && !shown.length && <LoaderCircle {...icon} className="af-spin" />}</div>
    </section>
  );
}

export function MyList({ items, onBrowse, onRemove, cardProps }) {
  const films = items.filter((item) => item.mediaType === "movie").length;
  const exportList = () => {
    const url = URL.createObjectURL(new Blob([letterboxdCsv(items)], { type: "text/csv" }));
    Object.assign(document.createElement("a"), { href: url, download: "afilm-letterboxd.csv" }).click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <section className="af-section af-list">
      <Reveal className="af-section__head">
        <h1>My list</h1>
        {films > 0 && (
          <div className="af-list__tools">
            <button type="button" className="af-button" onClick={exportList} title="Download a file that Letterboxd can import"><Download {...icon} />Export {films} film{films > 1 ? "s" : ""}</button>
            <a className="af-button" href="https://letterboxd.com/import/" target="_blank" rel="noreferrer" title="Open Letterboxd's importer"><LetterboxdIcon />Import on Letterboxd</a>
          </div>
        )}
      </Reveal>
      {items.length ? (
        <div className="af-grid">{items.map((media, index) => <PosterCard key={mediaKey(media)} media={media} eager={index < 12} {...cardProps(media)} saved onToggleSave={onRemove} />)}</div>
      ) : (
        <div className="af-empty"><Bookmark size={28} strokeWidth={1.5} aria-hidden="true" /><p>Your list is empty.</p><button type="button" className="af-button is-primary" onClick={onBrowse}>Find something</button></div>
      )}
    </section>
  );
}

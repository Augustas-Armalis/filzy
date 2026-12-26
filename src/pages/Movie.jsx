import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { mediaAnalyticsContext, useMovieAnalytics } from "@/lib/movieAnalytics";
import { buildMovieShareUrl, FEATURED_MEDIA, loadMovieHistory, MOVIE_HISTORY_KEY, parseMovieLocation, saveMovieHistory } from "@/lib/movie";
import { jumpTo, startSmoothScroll } from "@/lib/smoothScroll";
import { fetchHome, loadCachedHome, mediaKey, uniqueMedia } from "@/lib/movieCatalog";
import { useWatchlist } from "@/lib/movieLibrary";
import { AFILM_ABOUT, AFILM_AUTHOR, AFILM_IMAGE } from "@/content/seoCatalog";
import { absoluteUrl, toolJsonLd, useSeo } from "@/lib/seo";
import { Browse, ContinueRail, Hero, MyList, ReleaseTimeline } from "@/pages/movie/Home";
import { morph, onScreen } from "@/pages/movie/motion";
import { Dock, Header, progressRatio, VIEWS, Wordmark } from "@/pages/movie/parts";
import { SearchOverlay } from "@/pages/movie/SearchOverlay";
import { preloadDetails, Watch } from "@/pages/movie/Watch";
import "@/pages/movie.css";

const MAKER = { "@type": "Organization", name: AFILM_AUTHOR };
const SCHEMA = toolJsonLd({ name: "AFilm", description: AFILM_ABOUT, path: "/movie" });
Object.assign(SCHEMA["@graph"][0], { author: MAKER, creator: MAKER });

function readRoute() {
  const params = new URLSearchParams(window.location.search);
  const view = VIEWS.some((item) => item.id === params.get("view")) ? params.get("view") : "all";
  return { view, media: withSaved(parseMovieLocation(window.location)) };
}

// A link only names the title. Its name and position come from this device.
function withSaved(media) {
  if (!media) return null;
  const saved = loadMovieHistory().find((item) => mediaKey(item) === mediaKey(media));
  if (!saved) return media;
  const same = media.mediaType !== "tv" || (saved.season === media.season && saved.episode === media.episode);
  return { ...saved, ...media, title: saved.title || media.title, progress: same ? saved.progress : undefined };
}

// The frame of whatever was just pressed, with its rounded corners and edge.
function pressedPicture() {
  const target = window.event?.target;
  if (!(target instanceof Element)) return null;
  const card = target.closest(".af-card__open, .af-resume__open, .af-episode button");
  return card ? card.querySelector(".af-episode__art") || card : target.closest(".af-hero")?.querySelector(".af-hero__art:last-child") || null;
}

// Whether a title has its own page, asked once per title.
const ownPages = new Map();

function preview(media) {
  preloadDetails(media).catch(() => {});
}

export default function Movie() {
  const [route, setRoute] = useState(readRoute);
  const [home, setHome] = useState(() => loadCachedHome() || { popular: [], fresh: [] });
  const [homeStatus, setHomeStatus] = useState("loading");
  const [history, setHistory] = useState(loadMovieHistory);
  const [searchOpen, setSearchOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const watchlist = useWatchlist();
  // Letterboxd replaced saving. The old list stays reachable where it has films.
  const [views] = useState(() => VIEWS.filter((item) => item.id !== "list" || watchlist.items.length > 0));
  const catalogScroll = useRef(0);
  const pressed = useRef(null);
  const pressedTop = useRef(0);
  const { view, media: active, play } = route;
  const { track } = useMovieAnalytics(active);

  useEffect(() => {
    let current = true;
    fetchHome().then((next) => { if (current) { setHome(next); setHomeStatus("ready"); } }).catch(() => {
      if (!current) return;
      setHome((previous) => (previous.popular.length ? previous : { popular: FEATURED_MEDIA, fresh: [] }));
      setHomeStatus("offline");
    });
    return () => { current = false; };
  }, []);

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 24);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  useEffect(startSmoothScroll, []);
  const land = useCallback((top) => {
    jumpTo(top);
  }, []);
  // The page height changes with the view, so wait for layout before moving.
  const jump = useCallback((top) => { window.requestAnimationFrame(() => land(top)); }, [land]);

  useEffect(() => {
    if (!active || ownPages.has(active.id)) return;
    fetch(`/movie/${active.id}/`, { method: "HEAD" }).then(({ ok }) => {
      ownPages.set(active.id, ok);
      if (parseMovieLocation(window.location)?.id !== active.id) return;
      const url = new URL(buildMovieShareUrl(active, window.location.href, { ownPage: ok }));
      // A premiere invite keeps its hall, row and time.
      const shared = new URLSearchParams(window.location.search);
      ["room", "row", "at"].forEach((name) => { if (shared.has(name)) url.searchParams.set(name, shared.get(name)); });
      window.history.replaceState(window.history.state, "", url);
    }).catch(() => {});
  }, [active]);

  const openSearch = useCallback(() => { track("search_open"); setSearchOpen(true); }, [track]);
  const closeSearch = useCallback(() => setSearchOpen(false), []);

  // A press on "Play", "Resume" or an episode starts the film. Everything else
  // opens its poster first, so the browser hears a real press and allows sound.
  const select = useCallback((media, start = false) => {
    const saved = loadMovieHistory().find((item) => mediaKey(item) === mediaKey(media));
    const tv = media.mediaType === "tv";
    const season = tv ? media.season || saved?.season || 1 : undefined;
    const episode = tv ? media.episode || saved?.episode || 1 : undefined;
    const sameEpisode = !tv || (saved?.season === season && saved?.episode === episode);
    const next = { ...media, season, episode, progress: sameEpisode ? saved?.progress : undefined };
    const picture = pressedPicture();
    if (!readRoute().media) { catalogScroll.current = window.scrollY; pressed.current = picture; pressedTop.current = picture?.getBoundingClientRect().top || 0; }
    preloadDetails(next).catch(() => {});
    const history = saveMovieHistory(next);
    window.history.pushState({}, "", buildMovieShareUrl(next, window.location.href, { ownPage: ownPages.get(next.id) }));
    morph(picture, () => {
      setHistory(history);
      setRoute((current) => ({ ...current, media: next, play: start === true }));
    }, () => { land(0); return document.querySelector(".af-stage"); });
    if (!picture) jump(0);
  }, [jump, land]);

  // Catalog cards carry a placeholder first episode, so drop it and let the
  // saved position decide where a series opens.
  const selectCard = useCallback(({ season, episode, ...media }) => select(media), [select]);
  const playCard = useCallback(({ season, episode, ...media }) => select(media, true), [select]);
  const resume = useCallback((media) => select(media, true), [select]);

  const showView = useCallback((nextView) => {
    if (active) track("media_close", mediaAnalyticsContext(active) || {});
    const url = new URL(buildMovieShareUrl(null, window.location.href));
    if (nextView !== "all") url.searchParams.set("view", nextView);
    if (url.href !== window.location.href) window.history.pushState({}, "", url);
    setRoute({ view: nextView, media: null });
    return nextView;
  }, [active, track]);
  const changeView = useCallback((nextView) => { showView(nextView); track("catalog_filter", { view: nextView }); jump(0); }, [jump, showView, track]);
  // "Continue watching" may have appeared above in the meantime, so the picture
  // that was pressed goes back to the same height on the screen.
  const goBack = useCallback(() => {
    land(catalogScroll.current);
    const node = pressed.current;
    const drift = node?.isConnected && node.offsetParent ? node.getBoundingClientRect().top - pressedTop.current : 0;
    if (Math.abs(drift) > 1) land(catalogScroll.current + drift);
  }, [land]);
  const close = useCallback(() => {
    const stage = document.querySelector(".af-stage");
    const from = onScreen(stage) ? stage : null;
    morph(from, () => showView(view), () => { goBack(); return onScreen(pressed.current) ? pressed.current : null; });
    if (!from) window.requestAnimationFrame(goBack);
  }, [goBack, showView, view]);

  useEffect(() => {
    const sync = () => {
      const next = readRoute();
      setSearchOpen(false);
      setRoute((current) => {
        if (!next.media) { if (current.media) window.requestAnimationFrame(goBack); else jump(0); return next; }
        jump(0);
        return next;
      });
    };
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [goBack, jump]);

  useEffect(() => {
    const press = (event) => {
      const typing = event.target instanceof HTMLElement && event.target.closest("input, textarea, select");
      const command = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k";
      if (!command && !(event.key === "/" && !typing)) return;
      event.preventDefault();
      openSearch();
    };
    document.addEventListener("keydown", press, true);
    return () => document.removeEventListener("keydown", press, true);
  }, [openSearch]);

  const progressByKey = useMemo(() => new Map(history.map((item) => [mediaKey(item), item.progress])), [history]);
  const cardProps = useCallback((media) => ({
    progress: progressByKey.get(mediaKey(media)),
    onSelect: selectCard,
    onPreview: preview,
  }), [progressByKey, selectCard]);

  const library = useMemo(() => uniqueMedia([...home.popular, ...home.fresh]), [home]);
  const continuing = useMemo(() => history.filter((item) => { const ratio = progressRatio(item.progress); return ratio > 0.005 && ratio < 0.95; }), [history]);
  const heroItems = useMemo(() => library
    .filter((item) => (view === "all" || item.mediaType === view) && item.background && item.logo && Number(item.rating) >= 6)
    .slice(0, 5), [library, view]);
  const related = useMemo(() => {
    if (!active) return [];
    const genres = new Set(library.find((item) => mediaKey(item) === mediaKey(active))?.genres || active.genres || []);
    return library.filter((item) => mediaKey(item) !== mediaKey(active))
      .map((item, index) => ({ item, score: (item.mediaType === active.mediaType ? 1 : 0) + (item.genres || []).filter((genre) => genres.has(genre)).length * 2 - index / 200 }))
      .sort((a, b) => b.score - a.score).slice(0, 14).map((entry) => entry.item);
  }, [active, library]);
  const removeHistory = useCallback((media) => {
    const next = loadMovieHistory().filter((item) => mediaKey(item) !== mediaKey(media));
    window.localStorage.setItem(MOVIE_HISTORY_KEY, JSON.stringify(next));
    setHistory(next);
  }, []);
  const known = useMemo(() => (active ? { ...library.find((item) => mediaKey(item) === mediaKey(active)), ...active, ...(/^(?:Movie|Show) (?:tt)?\d+$/.test(active.title || "") ? { title: library.find((item) => mediaKey(item) === mediaKey(active))?.title || "" } : {}) } : null), [active, library]);

  useSeo({ title: "AFilm", description: AFILM_ABOUT, path: "/movie", author: AFILM_AUTHOR, jsonLd: SCHEMA, image: absoluteUrl(AFILM_IMAGE), imageAlt: "AFilm", robots: "noindex, nofollow, noarchive, nosnippet, noimageindex" });
  useEffect(() => {
    const place = known?.mediaType === "tv" ? ` S${known.season || 1} E${known.episode || 1}` : known?.year ? ` (${known.year})` : "";
    document.title = known?.title ? `${known.title}${place}` : "AFilm";
    if (!known || known.title) return undefined;
    // Opened from a link: the name arrives with the details.
    let current = true;
    preloadDetails(known).then(({ title, year }) => { if (current && title) document.title = `${title}${place || (year ? ` (${year})` : "")}`; }).catch(() => {});
    return () => { current = false; };
  }, [known]);

  return (
    <div className="af" data-mode={active ? "watch" : "browse"}>
      <Header views={views} view={active ? "" : view} onView={changeView} onSearch={openSearch} onHome={() => changeView("all")} scrolled={scrolled} />
      <div hidden={Boolean(active)}>
        {view === "list" ? (
          <MyList items={watchlist.items} cardProps={cardProps} onRemove={watchlist.toggle} onBrowse={() => changeView("all")} />
        ) : (
          <>
            <Hero key={view} items={heroItems} paused={Boolean(active) || searchOpen} onSelect={playCard} />
            <div className="af-content">
              {view === "all" && <ContinueRail items={continuing} onSelect={resume} onRemove={removeHistory} />}
              {view !== "tv" && <ReleaseTimeline items={home.fresh} loading={homeStatus === "loading"} cardProps={cardProps} />}
              <Browse key={view} view={view} seed={library.filter((item) => view === "all" || item.mediaType === view).slice(0, 36)} active={!active} cardProps={cardProps} onTrack={track} />
            </div>
          </>
        )}
        <footer className="af-footer"><span role="img" aria-label="AFilm"><Wordmark /></span><p>Scores from IMDb, Rotten Tomatoes and Metacritic. Video is provided by Vidup.</p><p>Made by {AFILM_AUTHOR}</p></footer>
      </div>
      {known && <Watch key={mediaKey(known)} media={known} autoStart={play === true} related={related} covered={searchOpen} cardProps={cardProps} onSelect={select} onClose={close} onHistory={setHistory} onTrack={track} />}
      {!active && <Dock views={views} view={view} onView={changeView} onSearch={openSearch} />}
      <SearchOverlay open={searchOpen} library={library} onClose={closeSearch} onSelect={selectCard} onPreview={preview} onTrack={track} />
    </div>
  );
}

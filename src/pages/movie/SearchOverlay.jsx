import { useEffect, useMemo, useRef, useState } from "react";
import { useLenis } from "lenis/react";
import { AnimatePresence, motion } from "framer-motion";
import { Clapperboard, CornerDownLeft, History, LayoutGrid, LoaderCircle, Play, Search, TrendingUp, Tv, X } from "lucide-react";
import { parseMediaInput, searchMedia } from "@/lib/movie";
import { mediaKey, mergeSearch, posterUrl, rankMedia } from "@/lib/movieCatalog";
import { loadRecentSearches, saveRecentSearch } from "@/lib/movieLibrary";
import { EASE, rise, stagger } from "@/pages/movie/motion";
import { icon, Poster, Scores } from "@/pages/movie/parts";
import { cn } from "@/lib/cn";

const SCOPES = [
  { id: "all", label: "All", Icon: LayoutGrid },
  { id: "movie", label: "Films", Icon: Clapperboard },
  { id: "tv", label: "Series", Icon: Tv },
];
const cache = new Map();

export function SearchOverlay({ open, library, onClose, onSelect, onPreview, onTrack }) {
  return <AnimatePresence>{open && <SearchPanel library={library} onClose={onClose} onSelect={onSelect} onPreview={onPreview} onTrack={onTrack} />}</AnimatePresence>;
}

function SearchPanel({ library, onClose, onSelect, onPreview, onTrack }) {
  const lenis = useLenis();
  const panelRef = useRef(null);
  const inputRef = useRef(null);
  const [query, setQuery] = useState("");
  const [type, setType] = useState("all");
  const [remote, setRemote] = useState({ key: "", items: [], status: "idle" });
  const [highlighted, setHighlighted] = useState(0);
  const [recent, setRecent] = useState(loadRecentSearches);
  const term = query.trim();
  const requestKey = `${type}:${term.toLowerCase()}`;

  useEffect(() => {
    const opener = document.activeElement;
    lenis?.stop();
    inputRef.current?.focus({ preventScroll: true });
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      lenis?.start();
      root.style.overflow = previous;
      if (opener instanceof HTMLElement && opener.isConnected && opener.tagName !== "IFRAME") opener.focus({ preventScroll: true });
    };
  }, [lenis]);

  useEffect(() => {
    if (term.length < 2 && !parseMediaInput(term, type)) return undefined;
    if (cache.has(requestKey)) { setRemote({ key: requestKey, items: cache.get(requestKey), status: "ready" }); return undefined; }
    const controller = new AbortController();
    setRemote((current) => ({ ...current, status: "loading" }));
    const timer = window.setTimeout(async () => {
      try {
        const items = await searchMedia(term, { signal: controller.signal, mediaType: type });
        cache.set(requestKey, items);
        setRemote({ key: requestKey, items, status: "ready" });
      } catch (error) {
        if (error?.name !== "AbortError") setRemote({ key: requestKey, items: [], status: "error" });
      }
    }, 130);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [requestKey, term, type]);

  const shown = useMemo(() => {
    if (!term) return library.filter((item) => type === "all" || item.mediaType === type).slice(0, 8);
    return mergeSearch(rankMedia(library, term, type), remote.key === requestKey ? remote.items : [], term);
  }, [library, remote, requestKey, term, type]);
  const loading = term.length > 1 && remote.status === "loading";
  const index = Math.min(highlighted, Math.max(0, shown.length - 1));
  const current = shown[index];

  useEffect(() => setHighlighted(0), [term, type]);
  useEffect(() => { panelRef.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: "nearest" }); }, [index]);
  useEffect(() => { if (current) onPreview(current); }, [current?.id, onPreview]);

  const choose = (media) => {
    if (!media) return;
    if (term) setRecent(saveRecentSearch(term));
    onTrack("search_result_open", { query: term.slice(0, 180), resultId: String(media.id), resultType: media.mediaType, resultTitle: String(media.title || "").slice(0, 180) });
    onSelect(media);
    onClose();
  };
  const keys = (event) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") { event.preventDefault(); if (query) setQuery(""); else onClose(); return; }
    if (event.key === "Enter" && event.target === inputRef.current) { event.preventDefault(); choose(current); return; }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!shown.length) return;
      event.preventDefault();
      setHighlighted((index + (event.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length);
      return;
    }
    if (event.key === "Tab") {
      const nodes = [...panelRef.current.querySelectorAll("input, button")];
      const edge = event.shiftKey ? nodes[0] : nodes.at(-1);
      if (document.activeElement === edge) { event.preventDefault(); (event.shiftKey ? nodes.at(-1) : nodes[0]).focus(); }
    }
  };

  return (
    <motion.div className="af-search" data-lenis-prevent role="dialog" aria-modal="true" aria-label="Search films and series" onKeyDown={keys} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.22 }}>
      {current?.image && <img key={mediaKey(current)} className="af-search__glow" src={posterUrl(current.image, "small")} alt="" aria-hidden="true" />}
      <motion.div ref={panelRef} className="af-search__panel" variants={stagger} initial="hidden" animate="shown">
        <motion.div variants={rise} className="af-search__field">
          {loading ? <LoaderCircle size={22} strokeWidth={1.75} className="af-spin" aria-hidden="true" /> : <Search size={22} strokeWidth={1.75} aria-hidden="true" />}
          <input ref={inputRef} name="movie-search" type="text" inputMode="search" enterKeyHint="go" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Films and series" aria-label="Search films and series" autoComplete="off" autoCorrect="off" spellCheck="false" role="combobox" aria-expanded="true" aria-controls="af-search-results" aria-activedescendant={current ? `af-result-${index}` : undefined} />
          {query && <button type="button" className="af-icon-button" onClick={() => { setQuery(""); inputRef.current?.focus(); }} aria-label="Clear search"><X {...icon} /></button>}
        </motion.div>
        <motion.div variants={rise} className="af-search__bar">
          <div className="af-chips" role="group" aria-label="Search in">
            {SCOPES.map(({ id, label, Icon }) => <button key={id} type="button" aria-pressed={type === id} onClick={() => { setType(id); inputRef.current?.focus(); }}><Icon size={16} strokeWidth={1.75} aria-hidden="true" />{label}</button>)}
          </div>
          <button type="button" className="af-search__close" onClick={onClose}>Close <kbd>esc</kbd></button>
        </motion.div>
        <div className="af-search__results" id="af-search-results" role="listbox" aria-label="Results">
          {!term && recent.length > 0 && (
            <div className="af-search__recent" role="presentation"><History size={16} strokeWidth={1.75} aria-hidden="true" />{recent.map((item) => <button key={item} type="button" onClick={() => { setQuery(item); inputRef.current?.focus(); }}>{item}</button>)}</div>
          )}
          {!term && <p className="af-search__label"><TrendingUp size={16} strokeWidth={1.75} aria-hidden="true" />Popular right now</p>}
          {shown.map((media, itemIndex) => (
            <motion.button key={mediaKey(media)} initial={{ opacity: 0, transform: "translateY(18px)" }} animate={{ opacity: 1, transform: "translateY(0px)" }} transition={{ duration: 0.45, ease: EASE, delay: Math.min(itemIndex, 9) * 0.035 }} id={`af-result-${itemIndex}`} type="button" role="option" aria-selected={itemIndex === index} tabIndex={-1} data-index={itemIndex} className={cn("af-result", itemIndex === index && "is-on")} onPointerMove={() => { if (itemIndex !== index) setHighlighted(itemIndex); }} onClick={() => choose(media)}>
              <Poster media={media} eager={itemIndex < 8} sizes="56px" />
              <span className="af-result__copy"><b>{media.title}</b><span>{media.mediaType === "tv" ? <Tv size={14} strokeWidth={1.75} aria-hidden="true" /> : <Clapperboard size={14} strokeWidth={1.75} aria-hidden="true" />}{[media.year, media.mediaType === "tv" ? "Series" : "Film", media.genres?.[0]].filter(Boolean).join(" · ")}</span></span>
              <Scores media={media} plain />
              <span className="af-result__go" aria-hidden="true">{itemIndex === index ? <><Play size={14} fill="currentColor" strokeWidth={0} /><CornerDownLeft size={14} strokeWidth={1.75} /></> : null}</span>
            </motion.button>
          ))}
          {term && !shown.length && !loading && (term.length > 1 || remote.status === "error") && (
            <div className="af-empty"><Search size={28} strokeWidth={1.5} aria-hidden="true" /><p>{remote.status === "error" ? "Search didn't load. Check your connection and try again." : `Nothing found for “${term}”. Try fewer words, or paste an IMDb link ID.`}</p></div>
          )}
          {loading && !shown.length && Array.from({ length: 5 }, (_, item) => <div key={item} className="af-result af-result--loading" aria-hidden="true"><i /><span><b /><em /></span></div>)}
        </div>
      </motion.div>
    </motion.div>
  );
}

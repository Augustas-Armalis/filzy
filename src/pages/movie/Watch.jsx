import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, Clapperboard, Clock, Play, Share2 } from "lucide-react";
import { buildMovieShareUrl, fetchMediaDetails, saveMovieHistory } from "@/lib/movie";
import { backdropUrl, mediaKey } from "@/lib/movieCatalog";
import { motion } from "framer-motion";
import { EASE, rise, stagger } from "@/pages/movie/motion";
import { Reveal } from "@/pages/movie/Reveal";
import { LetterboxdIcon } from "@/pages/movie/brandIcons";
import { Artwork, icon, PosterCard, progressRatio, Rail, SaveButton, Scores, TitleArt } from "@/pages/movie/parts";
import { Screen } from "@/pages/movie/Screen";
import { cn } from "@/lib/cn";

const detailCache = new Map();

export function preloadDetails(media) {
  const key = mediaKey(media);
  if (!detailCache.has(key)) {
    const request = fetchMediaDetails(media);
    request.catch(() => detailCache.delete(key));
    detailCache.set(key, request);
  }
  return detailCache.get(key);
}

function Trailer({ trailer, title }) {
  const [playing, setPlaying] = useState(false);
  useEffect(() => setPlaying(false), [trailer.id]);
  return (
    <section className="af-section af-trailer" id="trailer">
      <Reveal as="h2">Trailer</Reveal>
      <Reveal className="af-trailer__frame">
        {playing ? (
          <iframe src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(trailer.id)}?rel=0&autoplay=1`} title={`${title} trailer`} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
        ) : (
          <button type="button" onClick={() => setPlaying(true)} aria-label={`Play the ${title} trailer`}><Artwork src={`https://i.ytimg.com/vi/${encodeURIComponent(trailer.id)}/hqdefault.jpg`} type="movie" /><span className="af-card__play" aria-hidden="true"><Play size={22} fill="currentColor" strokeWidth={0} /></span></button>
        )}
      </Reveal>
    </section>
  );
}

function Episodes({ media, episodes, onEpisode }) {
  const seasons = useMemo(() => [...new Set(episodes.map((item) => item.season))].filter(Boolean).sort((a, b) => a - b), [episodes]);
  const [season, setSeason] = useState(media.season || 1);
  const list = useRef(null);
  useEffect(() => setSeason(media.season || 1), [media.id, media.season]);
  useEffect(() => {
    const current = list.current?.querySelector("[aria-current='true']");
    const track = current?.closest(".af-rail__track");
    if (track) track.scrollLeft = current.offsetLeft - track.offsetLeft - 60;
  }, [season, episodes, media.episode]);
  if (!episodes.length) return null;
  const now = Date.now();
  return (
    <section className="af-section af-episodes" ref={list}>
      <Reveal className="af-section__head">
        <h2>Episodes</h2>
        <div className="af-chips" role="group" aria-label="Season">{seasons.map((number) => <button key={number} type="button" aria-pressed={season === number} onClick={() => setSeason(number)}>Season {number}</button>)}</div>
      </Reveal>
      <Rail label="Episodes" className="af-rail--wide">
        {episodes.filter((item) => item.season === season).map((episode) => {
          const current = episode.season === (media.season || 1) && episode.episode === (media.episode || 1);
          const upcoming = Date.parse(episode.released || "") > now;
          return (
            <Reveal key={episode.id || episode.episode} role="listitem" className="af-episode">
              <button type="button" disabled={upcoming} aria-current={current} onClick={() => onEpisode(episode)}>
                <span className="af-episode__art"><Artwork src={episode.image} type="tv" />{!upcoming && <span className="af-card__play" aria-hidden="true"><Play size={16} fill="currentColor" strokeWidth={0} /></span>}</span>
                <b>{episode.episode}. {episode.title}</b>
                <span>{upcoming ? `Out ${new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(new Date(episode.released))}` : episode.description}</span>
              </button>
            </Reveal>
          );
        })}
      </Rail>
    </section>
  );
}

export function Watch({ media, autoStart, related, covered, watchlist, cardProps, onSelect, onClose, onHistory, onTrack }) {
  const [details, setDetails] = useState(() => ({ ...media, episodes: [], trailer: null }));
  const [copied, setCopied] = useState(false);
  const latest = useRef(details);
  latest.current = { ...details, season: media.season, episode: media.episode };

  useEffect(() => {
    let current = true;
    preloadDetails(media).then((found) => { if (current) setDetails({ ...media, ...found, season: media.season, episode: media.episode }); }).catch(() => {});
    return () => { current = false; };
  }, [media.id, media.mediaType]);

  const watchedRatio = progressRatio(media.progress);
  const resumeAt = watchedRatio > 0.005 && watchedRatio < 0.95 && media.progress.watched > 30 ? Math.floor(media.progress.watched) : 0;
  const next = useMemo(() => {
    if (media.mediaType !== "tv") return null;
    const aired = (details.episodes || []).filter((item) => item.season > 0 && !(Date.parse(item.released || "") > Date.now()))
      .sort((a, b) => a.season - b.season || a.episode - b.episode);
    const index = aired.findIndex((item) => item.season === (media.season || 1) && item.episode === (media.episode || 1));
    return index >= 0 ? aired[index + 1] || null : null;
  }, [details.episodes, media.episode, media.mediaType, media.season]);

  const playEpisode = useCallback((episode) => {
    const { episodes, trailer, ...rest } = latest.current;
    onSelect({ ...rest, season: episode.season, episode: episode.episode, progress: undefined }, true);
  }, [onSelect]);
  const saveProgress = useCallback((progress) => {
    const { episodes, trailer, cast, ...rest } = latest.current;
    onHistory(saveMovieHistory({ ...rest, progress }));
  }, [onHistory]);
  const playNext = useCallback(() => { if (next) playEpisode(next); }, [next, playEpisode]);

  const share = async () => {
    const url = buildMovieShareUrl(media, window.location.href);
    onTrack("media_share", {});
    try {
      if (navigator.share && window.matchMedia("(pointer: coarse)").matches) { await navigator.share({ title: details.title, url }); return; }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Closing the share sheet is not an error.
    }
  };
  const current = media.mediaType === "tv" ? (details.episodes || []).find((item) => item.season === (media.season || 1) && item.episode === (media.episode || 1)) : null;
  const facts = [["Director", details.director], ["Cast", details.cast?.slice(0, 5).join(", ")], ["Genres", details.genres?.join(", ")]].filter(([, value]) => value);

  return (
    <article className="af-watch">
      <motion.div className="af-light" aria-hidden="true" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 0.7, scale: 1 }} transition={{ duration: 1.4, ease: EASE }}><Artwork src={backdropUrl(details.background) || details.image} type={media.mediaType} eager /></motion.div>
      <div className="af-watch__bar">
        <button type="button" className="af-back" onClick={onClose}><ArrowLeft {...icon} /><span>Back</span></button>
      </div>
      <Screen key={`${mediaKey(media)}:${media.season || 0}:${media.episode || 0}`} media={media} details={details} autoStart={autoStart} resumeAt={resumeAt} next={next} covered={covered} onNext={playNext} onProgress={saveProgress} onTrack={onTrack} />
      <section className="af-about">
        <motion.div className="af-about__main" variants={stagger} initial="hidden" animate="shown">
          <motion.div variants={rise}><TitleArt media={{ ...details, title: details.title || media.title }} /></motion.div>
          {current && <motion.p variants={rise} className="af-about__episode">Season {media.season || 1}, episode {media.episode || 1}: {current.title}</motion.p>}
          <motion.div variants={rise} className="af-meta"><Scores media={details} />{details.year && <span>{details.year}</span>}{details.runtime && <span><Clock size={14} strokeWidth={1.75} aria-hidden="true" />{details.runtime}</span>}</motion.div>
          <motion.p variants={rise} className="af-about__text">{current?.description || details.detail}</motion.p>
          <motion.div variants={rise} className="af-about__actions">
            <SaveButton saved={watchlist.has(media)} title={details.title || media.title} onToggle={() => watchlist.toggle({ ...details, id: media.id, mediaType: media.mediaType })} />
            {details.trailer?.id && <button type="button" className="af-button" onClick={() => document.getElementById("trailer")?.scrollIntoView({ behavior: "smooth", block: "center" })}><Clapperboard {...icon} />Trailer</button>}
            <button type="button" className={cn("af-button", copied && "is-on")} onClick={share}>{copied ? <Check {...icon} /> : <Share2 {...icon} />}<span aria-live="polite">{copied ? "Link copied" : "Share"}</span></button>
            {media.mediaType === "movie" && /^tt\d+$/.test(media.id) && <a className="af-button" href={`https://letterboxd.com/imdb/${media.id}/`} target="_blank" rel="noreferrer" title="Log, rate or save it on Letterboxd"><LetterboxdIcon />Letterboxd</a>}
          </motion.div>
        </motion.div>
        {facts.length > 0 && <dl className="af-about__facts">{facts.map(([label, value]) => <Reveal key={label}><dt>{label}</dt><dd>{value}</dd></Reveal>)}</dl>}
      </section>
      {media.mediaType === "tv" && <Episodes media={media} episodes={details.episodes || []} onEpisode={playEpisode} />}
      {related.length > 0 && (
        <section className="af-section"><Reveal as="h2">More like this</Reveal><Rail label="More like this">{related.map((item) => <div key={mediaKey(item)} role="listitem"><PosterCard media={item} {...cardProps(item)} /></div>)}</Rail></section>
      )}
      {details.trailer?.id && <Trailer trailer={details.trailer} title={details.title || media.title} />}
    </article>
  );
}

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Play, X } from "lucide-react";
import { checkStill, cropTo, distinctStills, zoomPastBars } from "@/lib/movieStills";
import { Reveal } from "@/pages/movie/Reveal";
import { arrive, seen, icon, Rail } from "@/pages/movie/parts";
import { cn } from "@/lib/cn";

const thumb = (id, name) => `https://i.ytimg.com/vi/${encodeURIComponent(id)}/${name}.jpg`;
const MOST_STILLS = 9;

// YouTube names the video, and answers with an error once it has been removed.
export async function describe(trailer, signal) {
  try {
    const page = encodeURIComponent(`https://www.youtube.com/watch?v=${trailer.id}`);
    const response = await fetch(`https://www.youtube.com/oembed?format=json&url=${page}`, { signal });
    if (response.status === 400 || response.status === 404) return null;
    return response.ok ? { ...trailer, title: (await response.json()).title || trailer.title } : trailer;
  } catch {
    return trailer;
  }
}

function useTrailers(trailers) {
  const [known, setKnown] = useState(trailers);
  const ids = trailers.map(({ id }) => id).join();
  useEffect(() => {
    setKnown(trailers);
    const control = new AbortController();
    Promise.all(trailers.map((item) => describe(item, control.signal))).then((found) => { if (!control.signal.aborted) setKnown(found.filter(Boolean)); });
    return () => control.abort();
  }, [ids]);
  return known;
}

function load(src) {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image.naturalWidth > 120 ? image : null);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

// Each trailer carries three real frames of the film. Black fades, title cards
// and shots that two trailers share are left out.
function useStills(trailers) {
  const [stills, setStills] = useState([]);
  const ids = trailers.map(({ id }) => id).join();
  useEffect(() => {
    let current = true;
    setStills([]);
    const frames = trailers.flatMap(({ id }) => [1, 2, 3].map((number) => ({ id, number })));
    Promise.all(frames.map(async ({ id, number }) => checkStill(await load(thumb(id, `maxres${number}`)) || await load(thumb(id, `hq${number}`)))))
      .then((found) => { if (current) setStills(distinctStills(found.filter(Boolean)).slice(0, MOST_STILLS)); });
    return () => { current = false; };
  }, [ids]);
  return stills;
}

function TrailerCard({ trailer, film }) {
  const [playing, setPlaying] = useState(false);
  const [name, setName] = useState("maxresdefault");
  const [zoom, setZoom] = useState(1);
  const loaded = (event) => {
    const image = event.currentTarget;
    if (image.naturalWidth <= 120) { setName("hqdefault"); return; }
    setZoom(zoomPastBars(image));
    arrive(event);
  };
  return (
    <Reveal role="listitem" className="af-trailer">
      <div className="af-trailer__frame">
        {playing ? (
          <iframe src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(trailer.id)}?rel=0&autoplay=1&vq=hd2160`} title={trailer.title} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
        ) : (
          <button type="button" onClick={() => setPlaying(true)} aria-label={`Play ${trailer.title || `the ${film} trailer`}`}>
            <img ref={seen} className="af-art" crossOrigin="anonymous" style={{ transform: `scale(${zoom})` }} src={thumb(trailer.id, name)} alt="" loading="lazy" decoding="async" draggable="false" onLoad={loaded} onError={() => setName("hqdefault")} />
            <span className="af-card__play" aria-hidden="true"><Play size={20} fill="currentColor" strokeWidth={0} /></span>
          </button>
        )}
      </div>
      <p>{trailer.title}</p>
    </Reveal>
  );
}

// Shows the whole picture in its own shape, with any black bars left outside.
function Still({ still: { src, box, shape }, alt = "" }) {
  const w = 1 - 2 * box.x;
  const h = 1 - 2 * box.y;
  return (
    <span className="af-frame" style={{ "--shape": shape }}>
      <img src={src} alt={alt} decoding="async" draggable="false" style={{ width: `${100 / w}%`, height: `${100 / h}%`, left: `${(-100 * box.x) / w}%`, top: `${(-100 * box.y) / h}%` }} />
    </span>
  );
}

function Lightbox({ stills, start, film, onClose }) {
  const dialog = useRef(null);
  const track = useRef(null);
  const [index, setIndex] = useState(start);
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    track.current.scrollLeft = start * track.current.clientWidth;
    return () => node.close();
  }, [start]);
  const go = useCallback((step) => {
    const node = track.current;
    const target = Math.max(0, Math.min(stills.length - 1, Math.round(node.scrollLeft / node.clientWidth) + step));
    node.scrollTo({ left: target * node.clientWidth, behavior: "smooth" });
  }, [stills.length]);
  const press = (event) => {
    event.stopPropagation();
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.code];
    if (step) { event.preventDefault(); go(step); }
  };
  return (
    <dialog ref={dialog} className="af-lightbox" aria-label={`Stills from ${film}`} onKeyDown={press} onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (!event.target.closest("img, button")) onClose(); }}>
      <div ref={track} className="af-lightbox__track" onScroll={(event) => setIndex(Math.round(event.currentTarget.scrollLeft / event.currentTarget.clientWidth))}>
        {stills.map((still, number) => <div key={still.src}><Still still={still} alt={`${film}, still ${number + 1}`} /></div>)}
      </div>
      <button type="button" className="af-rail__arrow is-left" hidden={index === 0} onClick={() => go(-1)} aria-label="Previous still"><ChevronLeft {...icon} /></button>
      <button type="button" className="af-rail__arrow is-right" hidden={index === stills.length - 1} onClick={() => go(1)} aria-label="Next still"><ChevronRight {...icon} /></button>
      <button type="button" className="af-icon-button af-lightbox__close" onClick={onClose} aria-label="Close stills"><X {...icon} /></button>
      <span className="af-lightbox__count" aria-live="polite">{index + 1} / {stills.length}</span>
    </dialog>
  );
}

export function Extras({ trailers, film, onCover }) {
  const known = useTrailers(trailers);
  const stills = useStills(trailers);
  const [open, setOpen] = useState(null);
  useEffect(() => { onCover(open != null); }, [onCover, open]);
  return (
    <>
      {known.length > 0 && (
        <section className="af-section" id="trailer">
          <Reveal as="h2">{known.length > 1 ? "Trailers" : "Trailer"}</Reveal>
          <Rail label="Trailers" className="af-rail--trailers">{known.map((trailer) => <TrailerCard key={trailer.id} trailer={trailer} film={film} />)}</Rail>
        </section>
      )}
      {stills.length > 1 && (
        <section className="af-section">
          <Reveal as="h2">Stills</Reveal>
          <Rail label="Stills" className="af-rail--stills">
            {stills.map((still, index) => (
              <Reveal key={still.src} role="listitem" className="af-still">
                <button type="button" onClick={() => setOpen(index)} aria-label={`Open still ${index + 1} of ${stills.length}`}><Still still={{ ...still, ...cropTo(still) }} /></button>
              </Reveal>
            ))}
          </Rail>
        </section>
      )}
      {open != null && <Lightbox stills={stills} start={open} film={film} onClose={() => setOpen(null)} />}
    </>
  );
}

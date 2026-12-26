import { useCallback, useEffect, useRef, useState } from "react";
import { MOVIE_ANALYTICS_ADMIN_TOKEN_KEY, resolveMovieAnalyticsApi } from "@/lib/movieAnalytics";
import { AFILM_AUTHOR } from "@/content/seoCatalog";
import { useSeo } from "@/lib/seo";
import { cn } from "@/lib/cn";
import "@/pages/movie-admin.css";

const REFRESH_MS = 10_000;
const SPANS = [["today", "Today"], ["week", "7 days"], ["month", "30 days"], ["all", "All time"]];
const CHARTS = [["visits", "Visits"], ["people", "People"], ["plays", "Films"]];
const whole = new Intl.NumberFormat("en");
const dayName = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });
const said = (day) => dayName.format(new Date(`${day}T00:00:00Z`));
const regions = new Intl.DisplayNames(["en"], { type: "region" });
const countryName = (code) => { try { return code === "XX" ? "Unknown" : regions.of(code); } catch { return code; } };
const flag = (code) => (/^[A-Z]{2}$/.test(code) && code !== "XX" ? String.fromCodePoint(...[...code].map((letter) => 127397 + letter.charCodeAt(0))) : "");
const some = (number, one, many) => `${whole.format(number)} ${number === 1 ? one : many}`;
const lasting = (seconds) => { const minutes = Math.round(seconds / 60); return minutes < 60 ? `${minutes} min` : `${whole.format(Math.floor(minutes / 60))} h ${minutes % 60} min`; };

function Gate({ onOpen, busy, error }) {
  const [token, setToken] = useState("");
  return (
    <form className="af-admin__gate" onSubmit={(event) => { event.preventDefault(); onOpen(token.trim()); }}>
      <h1>AFilm</h1>
      <label htmlFor="af-admin-token">Admin token</label>
      <input id="af-admin-token" type="password" value={token} onChange={(event) => setToken(event.target.value)} autoComplete="current-password" spellCheck={false} />
      <button type="submit" disabled={!token.trim() || busy}>{busy ? "Opening" : "Open"}</button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

function Poster({ id }) {
  const [gone, setGone] = useState(!/^tt\d+$/.test(id));
  return <span className="af-admin__poster">{!gone && <img src={`https://images.metahub.space/poster/small/${id}/img`} alt="" loading="lazy" onError={() => setGone(true)} />}</span>;
}

function Choice({ label, options, value, onChange }) {
  return <div className="af-admin__choice" role="group" aria-label={label}>{options.map(([id, name]) => <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)}>{name}</button>)}</div>;
}

function Days({ days }) {
  const [shown, setShown] = useState("visits");
  const [at, setAt] = useState(null);
  const most = Math.max(1, ...days.map((day) => day[shown]));
  const day = days[at];
  return (
    <section className="af-admin__chart">
      <header><h2>Last 30 days</h2><Choice label="What the chart shows" options={CHARTS} value={shown} onChange={setShown} /></header>
      <div className="af-admin__days" onPointerLeave={() => setAt(null)}>
        <span className="af-admin__most">{whole.format(most)}</span>
        {days.map((item, index) => <button key={item.day} type="button" className={cn(index === at && "is-on")} onPointerEnter={() => setAt(index)} onFocus={() => setAt(index)} onBlur={() => setAt(null)} onClick={() => setAt(index)} aria-label={`${said(item.day)}: ${some(item.visits, "visit", "visits")}, ${some(item.people, "person", "people")}, ${some(item.plays, "film", "films")}`}><i style={{ height: `${(item[shown] / most) * 100}%` }} /></button>)}
        {day && <p className="af-admin__tip" style={{ "--at": (at + 0.5) / days.length }} aria-hidden="true"><b>{said(day.day)}</b><span>Visits<em>{whole.format(day.visits)}</em></span><span>People<em>{whole.format(day.people)}</em></span><span>Films<em>{whole.format(day.plays)}</em></span></p>}
      </div>
      <p className="af-admin__ends"><span>{said(days[0].day)}</span><span>Today</span></p>
    </section>
  );
}

function List({ title, items, name, before, wide }) {
  const top = Math.max(1, ...items.map(({ count }) => count));
  return (
    <section className={cn("af-admin__list", wide && "is-wide")}>
      <h2>{title}</h2>
      {items.length ? <ol>{items.map((item) => <li key={`${item.type || ""}${item.id || item.name}`} style={{ "--part": item.count / top }}>{before?.(item)}<span>{name ? name(item) : item.name}</span><b>{whole.format(item.count)}</b></li>)}</ol> : <p>Nothing yet</p>}
    </section>
  );
}

// How many, never who: the worker behind this keeps totals and no visitors.
export default function MovieAdmin() {
  useSeo({ title: "AFilm numbers", author: AFILM_AUTHOR, description: "How many people use AFilm and what is played.", path: "/movie/admin", robots: "noindex, nofollow, noarchive, nosnippet, noimageindex" });
  const api = resolveMovieAnalyticsApi();
  const [token, setToken] = useState(() => window.sessionStorage.getItem(MOVIE_ANALYTICS_ADMIN_TOKEN_KEY) || "");
  const [span, setSpan] = useState("today");
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const latest = useRef(0);

  const load = useCallback(async (secret, days) => {
    if (!api) { setError("Set VITE_AFILM_ANALYTICS_API to connect this local build."); return; }
    const turn = ++latest.current;
    setBusy(true);
    try {
      const response = await fetch(`${api}/afilm/analytics/summary?span=${days}`, { headers: { Authorization: `Bearer ${secret}` }, cache: "no-store", credentials: "omit" });
      if (turn !== latest.current) return;
      if (response.status === 401) { window.sessionStorage.removeItem(MOVIE_ANALYTICS_ADMIN_TOKEN_KEY); setToken(""); setData(null); setError("That token was not accepted."); return; }
      const next = response.ok ? await response.json() : null;
      if (!next?.live) { setError("The numbers could not be loaded. Trying again."); return; }
      window.sessionStorage.setItem(MOVIE_ANALYTICS_ADMIN_TOKEN_KEY, secret);
      setToken(secret); setData(next); setError("");
    } catch { if (turn === latest.current) setError("The numbers could not be loaded. Trying again."); } finally { if (turn === latest.current) setBusy(false); }
  }, [api]);

  useEffect(() => {
    if (!token) return undefined;
    load(token, span);
    const timer = window.setInterval(() => { if (!document.hidden) load(token, span); }, REFRESH_MS);
    const back = () => { if (!document.hidden) load(token, span); };
    document.addEventListener("visibilitychange", back);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", back); };
  }, [load, span, token]);

  if (!data) return <main className="af-admin"><Gate onOpen={(secret) => load(secret, span)} busy={busy} error={error} /></main>;
  const { live } = data;
  const people = data.fresh + data.returning;
  const early = data.since && data.since > data.days[0].day;
  return (
    <main className="af-admin">
      <header className="af-admin__head">
        <h1>AFilm</h1>
        <nav><a href="https://analytics.google.com/analytics/web/" target="_blank" rel="noreferrer">Google Analytics</a><a href="/movie/">Open AFilm</a></nav>
      </header>
      {error && <p className="af-admin__error" role="status">{error}</p>}

      <section className="af-admin__live" aria-label="Right now">
        <div>
          <h2><i className={cn(live.here > 0 && "is-live")} />Right now</h2>
          <strong>{whole.format(live.here)}</strong>
          <p>{live.here === 1 ? "person here" : "people here"}, {whole.format(live.watching)} watching</p>
          {live.countries.length > 0 && <ul className="af-admin__flags">{live.countries.map((item) => <li key={item.name}>{flag(item.name)} {countryName(item.name)}<b>{item.count}</b></li>)}</ul>}
        </div>
        <ol className="af-admin__now">{live.films.map((film) => <li key={`${film.type}${film.id}`}><Poster id={film.id} /><span>{film.title}</span><b>{film.count} watching</b></li>)}{!live.films.length && <li className="is-empty">No film is playing</li>}</ol>
      </section>

      <Choice label="Days" options={SPANS} value={span} onChange={setSpan} />
      <dl className="af-admin__totals">
        <div><dt>People</dt><dd>{whole.format(people)}</dd><p>{some(data.fresh, "new", "new")}, {whole.format(data.returning)} came back</p></div>
        <div><dt>Visits</dt><dd>{whole.format(data.visits)}</dd><p>Times AFilm was opened</p></div>
        <div><dt>Films played</dt><dd>{whole.format(data.plays)}</dd><p>{some(data.films.length, "title", data.films.length === 12 ? "titles or more" : "titles")}</p></div>
        <div><dt>Time watched</dt><dd>{lasting(data.seconds)}</dd><p>While a film plays</p></div>
      </dl>

      <Days days={data.days} />

      <div className="af-admin__lists">
        <List wide title="Most played" items={data.films} name={({ title }) => title} before={({ id }) => <Poster id={id} />} />
        <List title="Countries" items={data.countries} name={({ name }) => countryName(name)} before={({ name }) => <em>{flag(name)}</em>} />
        <List title="Devices" items={data.devices} />
        <List title="Came from" items={data.sources} />
      </div>
      <p className="af-admin__note">Totals only. No names, addresses or IDs are stored.{early && ` People, countries, devices and time are counted since ${said(data.since)}.`}</p>
    </main>
  );
}

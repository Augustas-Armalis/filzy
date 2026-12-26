import { useCallback, useEffect, useState } from "react";
import { MOVIE_ANALYTICS_ADMIN_TOKEN_KEY, resolveMovieAnalyticsApi } from "@/lib/movieAnalytics";
import { AFILM_AUTHOR } from "@/content/seoCatalog";
import { useSeo } from "@/lib/seo";
import "@/pages/movie-admin.css";

const REFRESH_MS = 60_000;
const count = new Intl.NumberFormat("en");
const dayName = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });
const said = (day) => dayName.format(new Date(`${day}T00:00:00Z`));

function Gate({ onOpen, busy, error }) {
  const [token, setToken] = useState("");
  return (
    <form className="af-admin__gate" onSubmit={(event) => { event.preventDefault(); onOpen(token.trim()); }}>
      <h1>AFilm numbers</h1>
      <label htmlFor="af-admin-token">Admin token</label>
      <input id="af-admin-token" type="password" value={token} onChange={(event) => setToken(event.target.value)} autoComplete="current-password" spellCheck={false} />
      <button type="submit" disabled={!token.trim() || busy}>{busy ? "Opening" : "Open"}</button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

function Total({ label, value }) {
  return (
    <section aria-label={label}>
      <h2>{label}</h2>
      <strong>{count.format(value.total)}</strong>
      <dl>{[["Today", value.today], ["7 days", value.week], ["30 days", value.month]].map(([name, number]) => <div key={name}><dt>{name}</dt><dd>{count.format(number)}</dd></div>)}</dl>
    </section>
  );
}

// How many, never who: the worker behind this keeps no visitors.
export default function MovieAdmin() {
  useSeo({ title: "AFilm numbers", author: AFILM_AUTHOR, description: "How many films were played on AFilm.", path: "/movie/admin", robots: "noindex, nofollow, noarchive, nosnippet, noimageindex" });
  const api = resolveMovieAnalyticsApi();
  const [token, setToken] = useState(() => window.sessionStorage.getItem(MOVIE_ANALYTICS_ADMIN_TOKEN_KEY) || "");
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (secret) => {
    if (!api) { setError("Set VITE_AFILM_ANALYTICS_API to connect this local build."); return; }
    setBusy(true);
    try {
      const response = await fetch(`${api}/afilm/analytics/summary`, { headers: { Authorization: `Bearer ${secret}` }, cache: "no-store", credentials: "omit" });
      if (response.status === 401) { window.sessionStorage.removeItem(MOVIE_ANALYTICS_ADMIN_TOKEN_KEY); setToken(""); setData(null); setError("That token was not accepted."); return; }
      const next = response.ok ? await response.json() : null;
      if (!next?.plays) { setError("The numbers could not be loaded. Try again in a moment."); return; }
      window.sessionStorage.setItem(MOVIE_ANALYTICS_ADMIN_TOKEN_KEY, secret);
      setToken(secret); setData(next); setError("");
    } catch { setError("The numbers could not be loaded. Try again in a moment."); } finally { setBusy(false); }
  }, [api]);

  useEffect(() => {
    if (!token) return undefined;
    load(token);
    const timer = window.setInterval(() => load(token), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load, token]);

  if (!data) return <main className="af-admin"><Gate onOpen={load} busy={busy} error={error} /></main>;
  const most = Math.max(1, ...data.days.map(({ plays }) => plays));
  const top = Math.max(1, ...data.titles.map(({ plays }) => plays));
  return (
    <main className="af-admin">
      <header>
        <h1>AFilm numbers</h1>
        <nav><a href="https://analytics.google.com/" target="_blank" rel="noreferrer">Google Analytics</a><a href="/movie">Open AFilm</a></nav>
      </header>
      {error && <p role="status">{error}</p>}
      <div className="af-admin__totals"><Total label="Films played" value={data.plays} /><Total label="Visits" value={data.visits} /></div>
      <section>
        <h2>Films played per day</h2>
        <ol className="af-admin__days">{data.days.map(({ day, plays, visits }) => <li key={day} title={`${said(day)}: ${plays} played, ${visits} visits`}><i style={{ height: `${(plays / most) * 100}%` }} /><span className="sr-only">{`${said(day)}: ${plays}`}</span></li>)}</ol>
        <p className="af-admin__ends"><span>{said(data.days[0].day)}</span><span>Today</span></p>
      </section>
      <section>
        <h2>Most played</h2>
        {data.titles.length ? <ol className="af-admin__titles">{data.titles.map(({ type, id, title, plays }) => <li key={`${type}${id}`}><span>{title}</span><b>{count.format(plays)}</b><i style={{ width: `${(plays / top) * 100}%` }} /></li>)}</ol> : <p>Nothing played yet.</p>}
      </section>
      <p className="af-admin__note">Only totals are counted. Who watched, from where and on what is not stored.</p>
    </main>
  );
}

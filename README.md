# Filzy

Filzy is a browser-first file toolkit built with React, Vite, Tailwind CSS, and Framer Motion.

- Beam sends files and folders between connected devices without storing a Filzy cloud copy.
- Convert handles supported image, video, audio, data, and subtitle conversions with batch controls.
- Compress targets an output size or percentage for video, images, and audio.
- Extract resolves genuine source formats for authorized YouTube media and performs compatible muxing or conversion.

## Local development

```bash
npm install
npm run dev
npm test
npm run build
npm run preview
```

The production build is written to `dist` and deployed to GitHub Pages by [the deployment workflow](.github/workflows/deploy.yml).

## Drop and Pool

Drop and Pool upload directly from the browser without a Filzy account, setup
form, or local helper. Filzy's Durable Object stores only short-link metadata:
note, expiry, filenames, sizes, and temporary download identifiers. It never
stores file bytes.

## AFilm

`/movie` lists films and series from Cinemeta, adds Tomatometer and
Metascore from Wikidata, and plays through a Vidup frame. None of them need a key. Saved
titles, progress, and scores stay in the browser.

Vidup ignores playback messages from the page and opens its ad on a mouse press
inside its frame. `src/pages/movie/Screen.jsx` therefore keeps a transparent
layer over the frame and gives the frame keyboard focus, so its real shortcuts
(Space, M, F, arrows) keep working. Pause, seek, and captions buttons reopen the
frame at the current second. On iPhone every tap inside the frame opens an ad,
so the layer stays on there too; Safari then keeps the film silent.

A film opens on its poster and loads Vidup only when someone presses play. That
press is what lets browsers start it with sound.

Vidup turns a viewer away for about ten seconds after four quick reloads, so
`reloadWait` paces them. It starts at 1080p until someone picks 2160p in its own
menu, then remembers that for every film; the page can only lead people there.
Safari starts films silent unless its Auto-Play setting allows the site, and
then only M inside the frame brings sound. Vidup also remembers a volume turned
down to nothing, so the player says which key fixes each case.
Trailers come from Cinemeta, and the stills are frames YouTube keeps for each one.

Every title in `src/content/films.json` gets its own page at build time, such as
`/movie/tt1375666/`, so a shared link shows that film's name and picture. Each
build adds the newest and most popular titles. Refresh the saved list with
`node scripts/films.mjs`. Titles outside it use `/movie/?id=` and share the
general AFilm image. `workers/share` could cover those too, but is not deployed.

Letterboxd gives no API access to personal projects, so films carry a button
that opens their Letterboxd page. Ratings open the title on their own site. My
list only shows on devices that saved something before that change.

Theatre (`src/pages/movie/theatre`) puts the same film on the screen of a 3D
hall. Three.js loads only when someone opens it. The frame never remounts: the
hall's camera gives a CSS `matrix3d` that lays the frame over a see-through hole
in the canvas, so the film is not restarted by entering, changing seats or
leaving. Halls are described in `rooms.js` and built in `build.js`. Film light is
taken from artwork and stills, because the film itself cannot be read. Seat
prices are decoration.

W A S D flies through the hall, Space climbs, Shift sinks, a click sits you in the
seat you look at. In Chrome on a computer the floor mirrors the playing film: a
backdrop filter in `mirror.js` flips the pixels under it, and the page never reads
them. Safari and phones mirror the artwork instead.

A premiere is only a link with the film, hall, row and time. Every browser starts
the film by its own clock, and late arrivals join at the elapsed second.

## AFilm analytics

Analytics start automatically on `/movie`. AFilm records session timing and presence, page/referrer, browser and device details,
search selections, playback events, and the current movie or episode. The
signaling Worker adds the connecting IP address and Cloudflare's approximate
country/region/city metadata; the browser is never trusted to supply those
fields. Raw sessions and events are deleted after 30 days.

The private dashboard is at `/movie/admin`. Its read endpoint requires the
`AFILM_ADMIN_TOKEN` Worker secret, and the dashboard keeps the entered token in
`sessionStorage` only. Never place this token in Vite environment variables or
commit it to the repository.

Before deploying the analytics Worker migration, set a strong random secret:

```bash
cd workers/signaling
npx wrangler secret put AFILM_ADMIN_TOKEN
npx wrangler deploy
```

The production frontend uses the existing signaling Worker URL. Local
end-to-end development can point at a local Worker with
`VITE_AFILM_ANALYTICS_API=http://127.0.0.1:8787`.

## Routing and SEO

Filzy uses `BrowserRouter` and clean paths. The Vite build creates a real HTML entry point for every indexable landing page and guide, plus route-specific metadata, structured data, visible prerendered copy, a sitemap, an RSS feed, and a noindex 404 page.

Examples:

- `/convert/png-to-svg`
- `/compress/video-to-25mb`
- `/extract/youtube-to-mp3`
- `/send/large-files`
- `/blog/png-to-svg-quality-guide`

The route catalog and guide content live in [src/content/seoCatalog.js](src/content/seoCatalog.js). The implementation and post-deployment indexing checklist are documented in [docs/SEO_GROWTH_SYSTEM.md](docs/SEO_GROWTH_SYSTEM.md).

After a production deployment, `npm run seo:indexnow` submits the catalog URLs to IndexNow. Run it only after the generated pages and public IndexNow key are live.

## Main structure

```text
src/
  App.jsx                  clean routes and page transitions
  components/              shared UI, navigation, tools, and SEO content
  content/seoCatalog.js    indexable routes and editorial guides
  hooks/                   Beam host state
  lib/                     conversion, compression, Beam, extraction, and SEO logic
  pages/                   Send, Convert, Compress, Extract, Receive, and Guides
workers/
  share/                   Link previews for AFilm titles
  signaling/               Beam coordination worker
  extractor/               narrow media streaming proxy
vite.config.js             app build, local proxy, and static SEO page generation
```

## Environment

Copy `.env.example` and configure only the services required for the feature you are running. Never commit Cloudflare API tokens, R2 secrets, or other account credentials.

/*
  GitHub Pages serves one HTML file for every film, so a shared link would
  always show the same preview. This Worker sits in front of filzy.site/movie
  and writes the film's own title, text and artwork into that HTML. If anything
  goes wrong, visitors get the untouched page.
*/
import { describe, isTitleId } from "./preview.js";

const CATALOGUE = "https://v3-cinemeta.strem.io/meta";
const ARTWORK = "images.metahub.space";
const DAY = 86_400;

async function loadMeta(type, id) {
  const response = await fetch(`${CATALOGUE}/${type === "tv" ? "series" : "movie"}/${id}.json`, {
    cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": DAY, "400-599": 60 } },
    signal: AbortSignal.timeout(2500),
  });
  return response.ok ? (await response.json()).meta : null;
}

// Every preview is 1200 by 630, the size Discord, WhatsApp, X and iMessage expect.
async function artwork(id, origin) {
  const crop = "w=1200&h=630&fit=cover&output=jpg&q=84";
  for (const [path, extra] of [["background/medium", ""], ["poster/medium", "&a=top"]]) {
    const response = await fetch(`https://wsrv.nl/?url=${ARTWORK}/${path}/${id}/img&${crop}${extra}`, {
      cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": 30 * DAY, "400-599": 300 } },
      signal: AbortSignal.timeout(8000),
    }).catch(() => null);
    if (response?.ok && response.headers.get("content-type")?.startsWith("image/")) {
      return new Response(response.body, { headers: { "content-type": "image/jpeg", "cache-control": `public, max-age=${7 * DAY}` } });
    }
  }
  return Response.redirect(`${origin}/branding/afilm-share.jpg`, 302);
}

function rewrite(page, preview) {
  let rewriter = new HTMLRewriter()
    .on("title", { element: (element) => { element.setInnerContent(preview.title); } })
    .on('link[rel="canonical"]', { element: (element) => { element.setAttribute("href", preview.url); } });
  for (const [selector, value] of Object.entries(preview.meta)) {
    rewriter = rewriter.on(`meta[${selector}]`, { element: (element) => { element.setAttribute("content", value); } });
  }
  return rewriter.transform(page);
}

export default {
  async fetch(request, env, context) {
    context.passThroughOnException();
    const url = new URL(request.url);
    const origin = `https://${url.host}`;
    const image = url.pathname.match(/^\/movie\/og\/(tt\d+)\.jpg$/);
    if (image) return artwork(image[1], origin);

    const id = url.searchParams.get("id");
    if (!["/movie", "/movie/"].includes(url.pathname) || !isTitleId(id) || !["GET", "HEAD"].includes(request.method)) return fetch(request);

    const type = url.searchParams.get("type") === "tv" ? "tv" : "movie";
    // Asking for the folder skips a redirect that would drop the film.
    const [page, meta] = await Promise.all([
      fetch(new Request(`${origin}/movie/`, request)),
      loadMeta(type, id).catch(() => null),
    ]);
    if (!meta?.name || !page.headers.get("content-type")?.includes("text/html")) return page;
    return rewrite(page, describe(meta, { origin, id, type, season: url.searchParams.get("season"), episode: url.searchParams.get("episode") }));
  },
};

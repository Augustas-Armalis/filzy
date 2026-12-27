import { defineConfig } from "vite";
import { fileURLToPath, URL } from "node:url";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import legacy from "@vitejs/plugin-legacy";
import { loadFilms } from "./scripts/films.mjs";
import { oldBrowsers } from "./scripts/old-browsers.mjs";
import {
  allSeoPages,
  DEFAULT_SOCIAL_IMAGE,
  guidePages,
  PUBLISHED_DATE,
  AFILM_ABOUT,
  AFILM_AUTHOR,
  AFILM_ICONS,
  AFILM_IMAGE,
  COPYRIGHT,
  MAKER_META,
  MAKER_SCHEMA,
  OWNED_BY,
  SITE_NAME,
  SITE_URL,
} from "./src/content/seoCatalog.js";

const EXTRACT_HOSTS = [
  "youtube.com",
  "youtu.be",
  "youtubei.googleapis.com",
  "jnn-pa.googleapis.com",
  "www.google.com",
  "googlevideo.com",
  "ytimg.com",
  "ggpht.com",
  "gstatic.com",
  "googleusercontent.com",
];
const EXTRACT_WORKER = "https://filzy-extractor.sendfilzy-cdf.workers.dev";

function allowedExtractTarget(value) {
  try {
    const target = new URL(value);
    return target.protocol === "https:"
      && !target.username
      && !target.password
      && (!target.port || target.port === "443")
      && EXTRACT_HOSTS.some((domain) => target.hostname === domain || target.hostname.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

function extractorDevProxy() {
  return {
    name: "filzy-extractor-dev-proxy",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/api/extract-proxy", async (request, response) => {
        const requestUrl = new URL(request.url || "/", "http://localhost");
        // Resolver and Browser Rendering routes live in the deployed Worker.
        // The previous dev middleware treated `/resolve` as a raw media proxy,
        // so local extraction always failed with “Unsupported extraction
        // target” even though production worked.
        if (requestUrl.pathname !== "/") {
          try {
            const headers = new Headers();
            for (const [name, value] of Object.entries(request.headers)) {
              if (!value || ["host", "content-length"].includes(name.toLowerCase())) continue;
              headers.set(name, Array.isArray(value) ? value.join(", ") : value);
            }
            headers.set("origin", request.headers.origin || "http://127.0.0.1:5173");
            const upstream = await fetch(`${EXTRACT_WORKER}${requestUrl.pathname}${requestUrl.search}`, {
              method: request.method || "GET",
              headers,
              redirect: "follow",
            });
            const safeHeaders = {};
            for (const name of ["content-type", "content-range", "accept-ranges", "cache-control", "etag", "last-modified"]) {
              const value = upstream.headers.get(name);
              if (value) safeHeaders[name] = value;
            }
            response.writeHead(upstream.status, safeHeaders);
            // These Worker routes are bounded (JSON metadata or a 1 MB Browser
            // Rendering chunk). Buffering them avoids a Node/Connect stream
            // hand-off that can leave the local response open indefinitely.
            response.end(Buffer.from(await upstream.arrayBuffer()));
          } catch (error) {
            response.writeHead(502, { "content-type": "application/json" });
            response.end(JSON.stringify({ error: error?.message || "Extractor Worker request failed" }));
          }
          return;
        }
        const target = requestUrl.searchParams.get("url") || "";
        if (!allowedExtractTarget(target)) {
          response.writeHead(400, { "content-type": "application/json" });
          response.end(JSON.stringify({ error: "Unsupported extraction target" }));
          return;
        }

        try {
          const chunks = [];
          let bodySize = 0;
          for await (const chunk of request) {
            bodySize += chunk.length;
            if (bodySize > 2 * 1024 * 1024) throw new Error("Request body is too large");
            chunks.push(chunk);
          }
          const method = (request.method || "GET").toUpperCase();
          const headers = new Headers();
          for (const [name, value] of Object.entries(request.headers)) {
            if (!value) continue;
            const lower = name.toLowerCase();
            if (["accept", "accept-language", "content-type", "range", "user-agent", "x-origin", "x-user-agent"].includes(lower) || lower.startsWith("x-youtube-") || lower.startsWith("x-goog-")) {
              headers.set(name, Array.isArray(value) ? value.join(", ") : value);
            }
          }
          if (new URL(target).hostname.endsWith("youtube.com") && method === "POST") headers.set("origin", "https://www.youtube.com");

          const upstream = await fetch(target, {
            method,
            headers,
            body: ["GET", "HEAD"].includes(method) ? undefined : Buffer.concat(chunks),
            redirect: "follow",
          });
          const safeHeaders = {};
          // Node's fetch transparently decompresses text responses, so never
          // forward the upstream compressed Content-Length with that body.
          for (const name of ["content-type", "content-range", "accept-ranges", "cache-control", "etag", "last-modified"]) {
            const value = upstream.headers.get(name);
            if (value) safeHeaders[name] = value;
          }
          response.writeHead(upstream.status, safeHeaders);
          if (!upstream.body) response.end();
          else Readable.fromWeb(upstream.body).pipe(response);
        } catch (error) {
          response.writeHead(502, { "content-type": "application/json" });
          response.end(JSON.stringify({ error: error?.message || "Proxy request failed" }));
        }
      });
    },
  };
}

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function absoluteUrl(path = "/") {
  return new URL(path, SITE_URL).href;
}

function fullTitle(page) {
  return page.author || page.title.includes(SITE_NAME) ? page.title : `${page.title} | ${SITE_NAME}`;
}

function replaceMeta(html, attribute, key, value) {
  const pattern = new RegExp(`<meta\\b(?=[^>]*\\b${attribute}=["']${key}["'])[^>]*>`, "i");
  const tag = `<meta ${attribute}="${key}" content="${escapeHtml(value)}" />`;
  return pattern.test(html) ? html.replace(pattern, () => tag) : html.replace("</head>", `    ${tag}\n  </head>`);
}

function replaceIcons(html, icons) {
  const tags = icons.map((icon) => `    <link ${Object.entries(icon).map(([key, value]) => `${key}="${value}"`).join(" ")} />\n`).join("");
  return html.replace(/[ \t]*<link\b(?=[^>]*\brel=["'](?:icon|shortcut icon|apple-touch-icon|manifest)["'])[^>]*>\n?/gi, "").replace("</head>", () => `${tags}  </head>`);
}

function breadcrumbItems(page) {
  if (page.path === "/") return [];
  const segments = page.path.split("/").filter(Boolean);
  const labels = { blog: "Guides", convert: "Convert", compress: "Compress", extract: "Extract", send: "Send" };
  const items = [{ "@type": "ListItem", position: 1, name: "Filzy", item: `${SITE_URL}/` }];
  segments.forEach((segment, index) => {
    const final = index === segments.length - 1;
    items.push({
      "@type": "ListItem",
      position: items.length + 1,
      name: final ? page.heading : labels[segment] || segment.replaceAll("-", " "),
      item: absoluteUrl(`/${segments.slice(0, index + 1).join("/")}`),
    });
  });
  return items;
}

function structuredData(page) {
  const graph = [
    MAKER_SCHEMA,
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: SITE_NAME,
      url: `${SITE_URL}/`,
      logo: { "@type": "ImageObject", url: `${SITE_URL}/branding/Filzy.svg` },
      sameAs: ["https://www.instagram.com/filzy.site/"],
      parentOrganization: { "@id": MAKER_SCHEMA["@id"] },
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: SITE_NAME,
      url: `${SITE_URL}/`,
      description: "Direct file transfer, local file conversion, media compression, and source-aware media extraction.",
      publisher: { "@id": `${SITE_URL}/#organization` },
      inLanguage: "en",
      ...OWNED_BY,
    },
  ];

  if (page.type === "article") {
    graph.push({
      "@type": "Article",
      "@id": `${absoluteUrl(page.path)}#article`,
      headline: page.heading,
      description: page.description,
      datePublished: page.datePublished,
      dateModified: page.dateModified,
      mainEntityOfPage: absoluteUrl(page.path),
      image: DEFAULT_SOCIAL_IMAGE,
      publisher: { "@id": `${SITE_URL}/#organization` },
      ...OWNED_BY,
    });
  } else if (page.type === "collection") {
    graph.push({
      "@type": "CollectionPage",
      name: page.heading,
      description: page.description,
      url: absoluteUrl(page.path),
      mainEntity: {
        "@type": "ItemList",
        itemListElement: guidePages.map((guide, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: guide.heading,
          url: absoluteUrl(guide.path),
        })),
      },
    });
  } else {
    graph.push({
      "@type": "WebApplication",
      "@id": `${absoluteUrl(page.path)}#app`,
      name: page.heading,
      description: page.description,
      url: absoluteUrl(page.path),
      applicationCategory: "MultimediaApplication",
      operatingSystem: "Any",
      browserRequirements: "Requires JavaScript and a modern web browser",
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
      publisher: { "@id": `${SITE_URL}/#organization` },
      ...OWNED_BY,
    });
    if (page.steps?.length) {
      graph.push({
        "@type": "HowTo",
        name: page.heading,
        description: page.description,
        step: page.steps.map((text, index) => ({ "@type": "HowToStep", position: index + 1, text })),
      });
    }
  }

  const breadcrumbs = breadcrumbItems(page);
  if (breadcrumbs.length) graph.push({ "@type": "BreadcrumbList", itemListElement: breadcrumbs });
  return { "@context": "https://schema.org", "@graph": graph };
}

function prerenderedContent(page) {
  const details = (page.sections || []).map((section) => `
        <section>
          <h2>${escapeHtml(section.heading)}</h2>
          <p>${escapeHtml(section.body)}</p>
        </section>`).join("");
  const steps = page.steps?.length ? `
        <section>
          <h2>How it works</h2>
          <ol>${page.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol>
        </section>` : "";
  const links = page.type === "collection"
    ? guidePages.map((guide) => `<li><a href="${guide.path}">${escapeHtml(guide.heading)}</a></li>`).join("")
    : (page.relatedPaths || []).map((path) => {
      const related = allSeoPages.find((candidate) => candidate.path === path);
      return related ? `<li><a href="${path}">${escapeHtml(related.heading)}</a></li>` : "";
    }).join("");

  // Crawlers read this static copy from the raw HTML, but real visitors must
  // never see it flash before React mounts and replaces #root. Rendering it in
  // a visually-hidden (screen-reader-clip) container keeps the text in the
  // document for indexing while making it invisible during the mount gap, so
  // there is no split-second unstyled "Filzy Beam / Send files" block on load.
  return `
    <div style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">
      <main>
        <p>${escapeHtml(page.eyebrow || "Filzy")}</p>
        <h1>${escapeHtml(page.heading)}</h1>
        <p>${escapeHtml(page.intro || page.description)}</p>${steps}${details}
        ${links ? `<nav aria-label="Related pages"><h2>Explore Filzy</h2><ul>${links}</ul></nav>` : ""}
      </main>
    </div>`;
}

function renderRouteHtml(template, page, { noindex = false, nofollow = false } = {}) {
  const url = absoluteUrl(page.path);
  let html = template.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(fullTitle(page))}</title>`);
  html = replaceMeta(html, "name", "description", page.description);
  const hiddenRobots = `noindex, ${nofollow ? "nofollow" : "follow"}, noarchive, nosnippet, noimageindex`;
  html = replaceMeta(html, "name", "robots", noindex ? hiddenRobots : "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1");
  html = replaceMeta(html, "name", "googlebot", noindex ? hiddenRobots : "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1");
  html = replaceMeta(html, "property", "og:type", page.type === "article" ? "article" : "website");
  html = replaceMeta(html, "property", "og:title", fullTitle(page));
  html = replaceMeta(html, "property", "og:description", page.description);
  html = replaceMeta(html, "property", "og:url", url);
  html = replaceMeta(html, "property", "og:image", page.image ? absoluteUrl(page.image) : DEFAULT_SOCIAL_IMAGE);
  if (page.image) {
    html = replaceMeta(html, "property", "og:image:width", "2400");
    html = replaceMeta(html, "property", "og:image:height", "1260");
  }
  html = replaceMeta(html, "property", "og:image:alt", page.heading);
  html = replaceMeta(html, "name", "twitter:title", fullTitle(page));
  html = replaceMeta(html, "name", "twitter:description", page.description);
  html = replaceMeta(html, "name", "twitter:image", page.image ? absoluteUrl(page.image) : DEFAULT_SOCIAL_IMAGE);
  html = replaceMeta(html, "name", "twitter:image:alt", page.heading);
  for (const [key, value] of Object.entries(MAKER_META)) html = replaceMeta(html, "name", key, value);
  if (page.author) {
    html = replaceMeta(html, "property", "og:site_name", "AFilm");
    html = replaceMeta(html, "name", "application-name", "AFilm");
    html = replaceMeta(html, "name", "apple-mobile-web-app-title", "AFilm");
    html = replaceIcons(html, AFILM_ICONS);
  }
  if (page.type === "article") {
    html = replaceMeta(html, "property", "article:published_time", page.datePublished);
    html = replaceMeta(html, "property", "article:modified_time", page.dateModified);
  }
  const canonical = `<link rel="canonical" href="${url}" />`;
  html = html.replace(/<link\b(?=[^>]*\brel=["']canonical["'])[^>]*>/i, canonical);
  const json = JSON.stringify(structuredData(page)).replaceAll("<", "\\u003c");
  html = html.replace(/<script\s+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/i, `<script type="application/ld+json" data-site-schema>${json}</script>`);
  html = html.replace('<div id="root"></div>', `<div id="root">${prerenderedContent(page)}</div>`);
  return html;
}

function renderFilmHtml(home, [id, type, name, year, score, genres]) {
  const title = year ? `${name} (${year})` : name;
  const description = [score && `IMDb ${score}.`, genres && `${genres}.`, "Watch on AFilm."].filter(Boolean).join(" ");
  const url = absoluteUrl(`/movie/${id}/`);
  const art = `https://wsrv.nl/?url=images.metahub.space/background/medium/${id}/img&w=1200&h=630&fit=cover&output=jpg&q=84&default=${encodeURIComponent(absoluteUrl(AFILM_IMAGE))}`;
  let html = home.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escapeHtml(title)}</title>`);
  for (const [attribute, key, value] of [
    ["name", "description", description], ["property", "og:type", type === "tv" ? "video.tv_show" : "video.movie"], ["property", "og:site_name", "AFilm"],
    ["property", "og:title", title], ["property", "og:description", description], ["property", "og:url", url],
    ["property", "og:image", art], ["property", "og:image:width", "1200"], ["property", "og:image:height", "630"], ["property", "og:image:alt", name],
    ["name", "twitter:title", title], ["name", "twitter:description", description], ["name", "twitter:image", art], ["name", "twitter:image:alt", name],
  ]) html = replaceMeta(html, attribute, key, value);
  html = html.replace(/<link\b(?=[^>]*\brel=["']canonical["'])[^>]*>/i, `<link rel="canonical" href="${url}" />`);
  // The page is ours, the film is not, so they are two separate things here.
  const film = { "@type": type === "tv" ? "TVSeries" : "Movie", name, url, image: art, ...(year && { datePublished: year }), ...(genres && { genre: genres.split(", ") }) };
  const about = { "@context": "https://schema.org", "@graph": [MAKER_SCHEMA, { "@type": "WebPage", name: `${title} on AFilm`, url, ...OWNED_BY, mainEntity: film }] };
  html = html.replace(/<script\s+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/i, () => `<script type="application/ld+json" data-site-schema>${JSON.stringify(about).replaceAll("<", "\\u003c")}</script>`);
  return html;
}

function sitemapXml() {
  const urls = allSeoPages.map((page) => `  <url>\n    <loc>${escapeHtml(absoluteUrl(page.path))}</loc>\n    <lastmod>${page.dateModified || PUBLISHED_DATE}</lastmod>\n  </url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

function rssXml() {
  const items = guidePages.map((page) => `    <item>\n      <title>${escapeHtml(page.heading)}</title>\n      <link>${escapeHtml(absoluteUrl(page.path))}</link>\n      <guid>${escapeHtml(absoluteUrl(page.path))}</guid>\n      <pubDate>${new Date(`${page.datePublished}T00:00:00Z`).toUTCString()}</pubDate>\n      <description>${escapeHtml(page.description)}</description>\n    </item>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel>\n    <title>Filzy guides</title>\n    <link>${SITE_URL}/blog</link>\n    <description>Guides to file conversion, compression, transfer, and source quality.</description>\n    <copyright>${COPYRIGHT}</copyright>\n${items}\n  </channel></rss>\n`;
}

function seoStaticPages() {
  return {
    name: "filzy-static-seo-pages",
    apply: "build",
    async writeBundle(outputOptions, bundle) {
      // The old-browser scripts are written on their own, without a page.
      if (!bundle["index.html"]) return;
      const outDir = outputOptions.dir || "dist";
      const template = await readFile(join(outDir, "index.html"), "utf8");

      for (const page of allSeoPages) {
        const destination = page.path === "/" ? join(outDir, "index.html") : join(outDir, page.path.slice(1), "index.html");
        await mkdir(join(destination, ".."), { recursive: true });
        await writeFile(destination, renderRouteHtml(template, page), "utf8");
      }

      // App-only routes still need a physical HTML entry point on GitHub Pages,
      // but stay out of the SEO catalog and sitemap.
      const appOnlyPages = [
        {
          path: "/movie",
          type: "website",
          title: "AFilm",
          author: AFILM_AUTHOR,
          heading: "AFilm",
          description: AFILM_ABOUT,
          image: AFILM_IMAGE,
          intro: AFILM_ABOUT,
          relatedPaths: [],
        },
        {
          path: "/movie/admin",
          type: "website",
          title: "AFilm numbers",
          author: AFILM_AUTHOR,
          heading: "AFilm numbers",
          description: "How many films were played on AFilm.",
          intro: "Private analytics access.",
          relatedPaths: [],
        },
      ];
      for (const page of appOnlyPages) {
        const destination = join(outDir, page.path.slice(1), "index.html");
        await mkdir(join(destination, ".."), { recursive: true });
        await writeFile(destination, renderRouteHtml(template, page, { noindex: true, nofollow: true }), "utf8");
      }

      // A small page per film, so its link shows its own name and picture.
      const films = await loadFilms();
      const home = await readFile(join(outDir, "movie", "index.html"), "utf8");
      for (let index = 0; index < films.length; index += 200) {
        await Promise.all(films.slice(index, index + 200).map(async (film) => {
          const folder = join(outDir, "movie", film[0]);
          await mkdir(folder, { recursive: true });
          await writeFile(join(folder, "index.html"), renderFilmHtml(home, film), "utf8");
        }));
      }

      const notFound = {
        path: "/not-found",
        type: "website",
        title: "Page not found",
        heading: "Page not found",
        description: "This Filzy page does not exist.",
        intro: "Return to Filzy to send, convert, compress, or extract a file.",
        relatedPaths: ["/", "/convert", "/compress", "/extract"],
      };
      const notFoundHtml = renderRouteHtml(template, notFound, { noindex: true });
      await mkdir(join(outDir, "not-found"), { recursive: true });
      await writeFile(join(outDir, "not-found", "index.html"), notFoundHtml, "utf8");
      await writeFile(join(outDir, "404.html"), notFoundHtml, "utf8");
      await writeFile(join(outDir, "sitemap.xml"), sitemapXml(), "utf8");
      await writeFile(join(outDir, "feed.xml"), rssXml(), "utf8");
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  // Filzy is served from the root custom domain. Absolute assets also let the
  // same built index work as GitHub Pages' clean-URL SPA fallback.
  base: "/",
  plugins: [
    react(),
    tailwindcss(),
    extractorDevProxy(),
    // TV browsers from 2018 on get their own scripts and styles.
    legacy({ targets: ["chrome >= 53", "safari >= 11", "ios >= 11", "firefox >= 60"], modernPolyfills: false }),
    oldBrowsers(),
    seoStaticPages(),
  ],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
});

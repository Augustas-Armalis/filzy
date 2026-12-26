export const isTitleId = (id) => /^tt\d{5,10}$/.test(id || "");

const clip = (text, length) => {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  return clean.length <= length ? clean : `${clean.slice(0, length).replace(/\s+\S*$/, "").replace(/[,.;:]$/, "")}…`;
};

// Turns a Cinemeta record into everything a link preview needs.
export function describe(meta, { origin, id, type, season, episode }) {
  const tv = type === "tv";
  const seasonNumber = Number.parseInt(season, 10);
  const episodeNumber = Number.parseInt(episode, 10);
  const current = tv && seasonNumber > 0 && episodeNumber > 0
    ? (meta.videos || []).find((video) => video.season === seasonNumber && (video.episode ?? video.number) === episodeNumber)
    : null;
  const year = String(meta.releaseInfo || meta.year || "").match(/\d{4}/)?.[0];
  const name = clip(meta.name, 90);
  const heading = current ? `${name}, S${seasonNumber} E${episodeNumber}` : year ? `${name} (${year})` : name;
  const rating = Number(meta.imdbRating) > 0 ? `★ ${Number(meta.imdbRating).toFixed(1)} IMDb` : "";
  const facts = [rating, tv ? "Series" : meta.runtime, (meta.genres || meta.genre || []).slice(0, 2).join(", ")].filter(Boolean).join(" · ");
  const story = clip(current?.overview || current?.description || meta.description, 190);
  const lines = [current?.name || current?.title, facts, story].filter(Boolean);
  const query = new URLSearchParams({ id, type, ...(current ? { season: seasonNumber, episode: episodeNumber } : {}) });
  const url = `${origin}/movie/?${query}`;
  const image = `${origin}/movie/og/${id}.jpg`;
  return {
    url,
    title: `${heading} | AFilm`,
    meta: {
      'name="description"': lines.join(" · "),
      'property="og:type"': tv ? "video.tv_show" : "video.movie",
      'property="og:site_name"': "AFilm",
      'property="og:title"': heading,
      'property="og:description"': lines.join("\n"),
      'property="og:url"': url,
      'property="og:image"': image,
      'property="og:image:width"': "1200",
      'property="og:image:height"': "630",
      'property="og:image:alt"': `${name} artwork`,
      'name="twitter:title"': heading,
      'name="twitter:description"': lines.join(" · "),
      'name="twitter:image"': image,
      'name="twitter:image:alt"': `${name} artwork`,
    },
  };
}

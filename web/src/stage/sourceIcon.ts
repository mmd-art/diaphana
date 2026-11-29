// A source's own icon and name for its chip (D-023; captain, 2026-11-29): the icon is fetched from the
// source's own site by the browser, never from a third party's icon service, and never by this server.

/**
 * Where a site of the agreed list (server/routes/sources.mjs, SITES) keeps its icon when it is not at
 * /favicon.ico: read from each site's own `<link rel="icon">` on 2026-11-29. A path that has moved since
 * simply fails to load, and the chip shows the neutral icon.
 */
const ICON_PATH: Readonly<Record<string, string>> = {
  "medlineplus.gov": "/images/favicon.ico",
  "www.nhs.uk": "/static/nhsuk/img/favicons/favicon.68c7f017cfba.ico",
  "my.clevelandclinic.org": "/assets/imgs/favicon.ico",
  "www.niams.nih.gov": "/themes/niams/favicon.ico",
};

/** A row of sources shows this many as chips; the rest are behind its `+N` (captain, 2026-11-29). */
export const SHOWN = 2;
/** How many of a row's sources its `+N` stands for: 0 when every one has a chip. */
export const restOf = (count: number) => Math.max(0, count - SHOWN);

/** Tavily's own icon, from its own site: the mark beside sources its search found. */
export const TAVILY_ICON = "https://www.tavily.com/favicon.ico";

const hostOf = (url: string): string | null => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" ? u.hostname : null;
  } catch {
    return null;
  }
};

/** The address of the icon of the site a page is on, or null for a page that is not on https. */
export function iconOf(url: string): string | null {
  const host = hostOf(url);
  return host ? `https://${host}${ICON_PATH[host] ?? "/favicon.ico"}` : null;
}

/** What a chip calls its source: the publisher the route named, or else the site, never the page's long title. */
export function nameOf(source: { url: string; publisher?: string; title: string }): string {
  return source.publisher?.trim() || hostOf(source.url)?.replace(/^www\./, "") || source.title;
}

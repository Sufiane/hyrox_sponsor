import { absoluteUrl } from './seo.ts';

export interface SitemapEntry {
  path: string;
  lastmod?: string;
}

export interface SitemapPage<T> {
  items: T[];
  nextCursor: string | null;
}

export interface CollectedEntries {
  entries: SitemapEntry[];
  failed: boolean;
}

export const STATIC_SITEMAP_PATHS: readonly string[] = ['/', '/athletes', '/auctions', '/results'];
export const MAX_SITEMAP_URLS = 5_000;
export const MAX_PAGES_PER_SOURCE = 20;

const XML_ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

function escapeXml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => XML_ESCAPES[char] ?? char);
}

export function buildSitemapXml(origin: string, entries: readonly SitemapEntry[]): string {
  const urls = entries.map((entry) => {
    const lastmod = entry.lastmod == null ? '' : `<lastmod>${escapeXml(entry.lastmod)}</lastmod>`;

    return `<url><loc>${escapeXml(absoluteUrl(origin, entry.path))}</loc>${lastmod}</url>`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>\n`;
}

export async function collectEntries<T>(
  fetchPage: (cursor: string | null) => Promise<SitemapPage<T> | null>,
  toEntry: (item: T) => SitemapEntry,
  limit: number,
): Promise<CollectedEntries> {
  const entries: SitemapEntry[] = [];
  let failed = false;
  let cursor: string | null = null;

  for (let pageCount = 0; pageCount < MAX_PAGES_PER_SOURCE && entries.length < limit; pageCount += 1) {
    const page = await fetchPage(cursor);

    if (page == null) {
      failed = true;

      break;
    }

    for (const item of page.items) {
      entries.push(toEntry(item));
    }

    if (page.nextCursor == null) {
      break;
    }

    cursor = page.nextCursor;
  }

  return { entries: entries.slice(0, limit), failed };
}

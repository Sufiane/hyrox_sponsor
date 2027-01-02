import { publicAthleteSearchApi } from '../../lib/athlete-search/athlete-search-api.server.ts';
import { publicAuctionApi } from '../../lib/auctions/public-auction-api.server.ts';
import { publicResultsApi } from '../../lib/results/public-results-api.server.ts';
import { resolveClientIp } from '../../lib/server/client-ip.ts';
import { resolveSiteOrigin } from '../../lib/seo/seo.ts';
import { collectSitemapEntries } from '../../lib/seo/sitemap-entries.ts';
import { buildSitemapXml } from '../../lib/seo/sitemap.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ url, fetch, getClientAddress }) => {
  const clientIp = resolveClientIp(getClientAddress);
  const { entries, failed } = await collectSitemapEntries({
    results: publicResultsApi(fetch),
    auctions: publicAuctionApi(fetch, clientIp),
    athletes: publicAthleteSearchApi(fetch, clientIp),
  });
  const origin = resolveSiteOrigin(import.meta.env.VITE_SITE_URL, url.origin);

  if (failed) {
    console.warn('sitemap_source_failed: serving a partial sitemap');
  }

  return new Response(buildSitemapXml(origin, entries), {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': failed ? 'public, max-age=60' : 'public, max-age=3600',
    },
  });
};

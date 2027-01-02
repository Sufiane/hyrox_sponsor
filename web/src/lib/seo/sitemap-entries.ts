import { parseSearchParams } from '../athlete-search/athlete-search-url.ts';
import type { AthleteSearchApi } from '../athlete-search/athlete-search-api.ts';
import type { PublicAuctionApi } from '../auctions/public-auction-api.ts';
import type { ResultsApi } from '../results/results-api.ts';
import { MAX_SITEMAP_URLS, STATIC_SITEMAP_PATHS, collectEntries } from './sitemap.ts';
import type { CollectedEntries, SitemapEntry } from './sitemap.ts';

export interface SitemapApis {
  results: Pick<ResultsApi, 'listRaces'>;
  auctions: Pick<PublicAuctionApi, 'list'>;
  athletes: Pick<AthleteSearchApi, 'search'>;
}

export async function collectSitemapEntries(apis: SitemapApis): Promise<CollectedEntries> {
  const entries: SitemapEntry[] = STATIC_SITEMAP_PATHS.map((path) => ({ path }));
  const searchDefaults = parseSearchParams(new URLSearchParams());

  const races = await collectEntries(
    async (cursor) => {
      const result = await apis.results.listRaces(cursor ?? undefined);

      return result.ok ? result.value : null;
    },
    (race) => ({ path: `/results/${encodeURIComponent(race.id)}` }),
    MAX_SITEMAP_URLS - entries.length,
  );

  entries.push(...races.entries);

  const auctions = await collectEntries(
    async (cursor) => {
      const result = await apis.auctions.list(cursor == null ? {} : { cursor });

      return result.ok ? result.value : null;
    },
    (auction) => ({ path: `/auctions/${encodeURIComponent(auction.id)}` }),
    MAX_SITEMAP_URLS - entries.length,
  );

  entries.push(...auctions.entries);

  const athletes = await collectEntries(
    async (cursor) => {
      const result = await apis.athletes.search({ ...searchDefaults, cursor });

      return result.ok ? result.value : null;
    },
    (athlete) => ({ path: `/athletes/${encodeURIComponent(athlete.id)}` }),
    MAX_SITEMAP_URLS - entries.length,
  );

  entries.push(...athletes.entries);

  return { entries, failed: races.failed || auctions.failed || athletes.failed };
}

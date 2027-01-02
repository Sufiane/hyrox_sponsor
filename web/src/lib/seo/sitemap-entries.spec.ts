import { athleteItem, athletePage, raceItem } from '../athlete-search/test-fixtures.ts';
import { detailFixture } from '../auctions/auction-fixtures.ts';
import { collectSitemapEntries } from './sitemap-entries.ts';
import type { SitemapApis } from './sitemap-entries.ts';

const FAILED = { ok: false, status: 502, code: 'request_failed' } as const;

function apis(overrides: Partial<SitemapApis> = {}): SitemapApis {
  return {
    results: { listRaces: async () => ({ ok: true, value: { items: [raceItem({ id: 'r 1' })], nextCursor: null } }) },
    auctions: {
      list: async () => ({
        ok: true,
        value: { items: [detailFixture({ id: 'au1' })], nextCursor: null, serverNow: '2027-01-01T00:00:00.000Z' },
      }),
    },
    athletes: { search: async () => ({ ok: true, value: athletePage({ items: [athleteItem({ id: 'ath_1' })] }) }) },
    ...overrides,
  };
}

function paths(entries: { path: string }[]): string[] {
  return entries.map((entry) => entry.path);
}

describe('collectSitemapEntries', () => {
  describe('when every upstream works', () => {
    it('lists static and dynamic paths', async () => {
      const result = paths((await collectSitemapEntries(apis())).entries);

      expect(result).toEqual(
        expect.arrayContaining(['/', '/athletes', '/results/r%201', '/auctions/au1', '/athletes/ath_1']),
      );
    });
  });

  describe('when listing static paths', () => {
    it('leaves out the noindex legal pages', async () => {
      const result = paths((await collectSitemapEntries(apis())).entries);

      expect(result).not.toContain('/terms');
      expect(result).not.toContain('/privacy');
    });
  });

  describe('when no upstream fails', () => {
    it('reports no failure', async () => {
      expect((await collectSitemapEntries(apis())).failed).toBe(false);
    });
  });

  describe('when an upstream fails', () => {
    it('reports the failure', async () => {
      expect((await collectSitemapEntries(apis({ results: { listRaces: async () => FAILED } }))).failed).toBe(true);
    });

    it('still returns the static and other dynamic paths', async () => {
      const result = paths((await collectSitemapEntries(apis({ results: { listRaces: async () => FAILED } }))).entries);

      expect(result).toContain('/');
      expect(result).toContain('/auctions/au1');
      expect(result.some((path) => path.startsWith('/results/'))).toBe(false);
    });
  });
});

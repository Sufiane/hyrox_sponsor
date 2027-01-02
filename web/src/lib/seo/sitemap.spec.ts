import { MAX_PAGES_PER_SOURCE, buildSitemapXml, collectEntries } from './sitemap.ts';
import type { SitemapPage } from './sitemap.ts';

function page(ids: string[], nextCursor: string | null): SitemapPage<string> {
  return { items: ids, nextCursor };
}

describe('buildSitemapXml', () => {
  describe('when entries have no lastmod', () => {
    it('emits absolute locs only', () => {
      const xml = buildSitemapXml('https://hyrox.example', [{ path: '/' }, { path: '/athletes' }]);

      expect(xml).toContain('<loc>https://hyrox.example/</loc></url>');
      expect(xml).toContain('<loc>https://hyrox.example/athletes</loc></url>');
      expect(xml).not.toContain('<lastmod>');
    });
  });

  describe('when an entry has a lastmod', () => {
    it('includes it', () => {
      const xml = buildSitemapXml('https://hyrox.example', [{ path: '/a', lastmod: '2027-01-02' }]);

      expect(xml).toContain('<lastmod>2027-01-02</lastmod>');
    });
  });

  describe('when a path has xml special characters', () => {
    it('escapes them', () => {
      const xml = buildSitemapXml('https://hyrox.example', [{ path: '/a?x=1&y=<2>' }]);

      expect(xml).toContain('/a?x=1&amp;y=&lt;2&gt;');
    });
  });
});

describe('collectEntries', () => {
  const toEntry = (id: string): { path: string } => ({ path: `/${id}` });

  describe('when the source has several pages', () => {
    it('follows the cursor until it ends', async () => {
      const fetchPage = vi.fn(async (cursor: string | null) =>
        cursor == null ? page(['a'], 'c1') : page(['b'], null),
      );

      const { entries, failed } = await collectEntries(fetchPage, toEntry, 100);

      expect(failed).toBe(false);
      expect(entries).toEqual([{ path: '/a' }, { path: '/b' }]);
      expect(fetchPage).toHaveBeenCalledTimes(2);
    });
  });

  describe('when the limit is reached', () => {
    it('stops and trims to the limit', async () => {
      const fetchPage = vi.fn(async () => page(['a', 'b', 'c'], 'more'));

      const { entries } = await collectEntries(fetchPage, toEntry, 2);

      expect(entries).toHaveLength(2);
      expect(fetchPage).toHaveBeenCalledTimes(1);
    });
  });

  describe('when the cursor never ends', () => {
    it('stops at the page cap', async () => {
      const fetchPage = vi.fn(async () => page(['a'], 'more'));

      await collectEntries(fetchPage, toEntry, 1_000);

      expect(fetchPage).toHaveBeenCalledTimes(MAX_PAGES_PER_SOURCE);
    });
  });

  describe('when a page fails', () => {
    it('keeps what was collected', async () => {
      const fetchPage = vi.fn(async (cursor: string | null) => (cursor == null ? page(['a'], 'c1') : null));

      expect(await collectEntries(fetchPage, toEntry, 100)).toEqual({ entries: [{ path: '/a' }], failed: true });
    });
  });
});

import { buildSearchHref, hasActiveFilters, parseSearchParams } from './athlete-search-url.ts';
import { DEFAULT_PARAMS } from './test-fixtures.ts';

describe('parseSearchParams', () => {
  describe('when the query string is empty', () => {
    it('returns the defaults', () => {
      expect(parseSearchParams(new URLSearchParams())).toEqual(DEFAULT_PARAMS);
    });
  });

  describe('when values are valid', () => {
    it('keeps them', () => {
      const parsed = parseSearchParams(
        new URLSearchParams('q=%20sam%20&division=RELAY_MIXED&hasOpenAuctions=1&sort=sponsored&raceId=r1&cursor=abc'),
      );

      expect(parsed).toEqual({
        q: 'sam',
        raceId: 'r1',
        division: 'RELAY_MIXED',
        hasOpenAuctions: true,
        sort: 'sponsored',
        cursor: 'abc',
      });
    });

    it('accepts the literal true for hasOpenAuctions', () => {
      expect(parseSearchParams(new URLSearchParams('hasOpenAuctions=true')).hasOpenAuctions).toBe(true);
    });
  });

  describe('when values are junk', () => {
    it('drops unknown division and sort', () => {
      const parsed = parseSearchParams(new URLSearchParams('division=NOPE&sort=trust&hasOpenAuctions=false'));

      expect(parsed).toEqual(DEFAULT_PARAMS);
    });

    it('trims q to 50 characters', () => {
      expect(parseSearchParams(new URLSearchParams(`q=${'a'.repeat(80)}`)).q).toHaveLength(50);
    });

    it('drops an oversized cursor', () => {
      expect(parseSearchParams(new URLSearchParams(`cursor=${'a'.repeat(201)}`)).cursor).toBeNull();
    });
  });
});

describe('buildSearchHref', () => {
  describe('when nothing is set', () => {
    it('returns the bare path', () => {
      expect(buildSearchHref(DEFAULT_PARAMS, {})).toBe('/athletes');
    });
  });

  describe('when toggling a filter on a paged result', () => {
    it('keeps q and clears the cursor', () => {
      const href = buildSearchHref({ ...DEFAULT_PARAMS, q: 'sam', cursor: 'abc' }, { hasOpenAuctions: true });

      expect(href).toBe('/athletes?q=sam&hasOpenAuctions=1');
    });
  });

  describe('when the patch sets the cursor', () => {
    it('keeps it', () => {
      expect(buildSearchHref(DEFAULT_PARAMS, { cursor: 'next' })).toBe('/athletes?cursor=next');
    });
  });

  describe('when the patch resets the cursor explicitly', () => {
    it('drops it', () => {
      expect(buildSearchHref({ ...DEFAULT_PARAMS, cursor: 'abc' }, { cursor: null })).toBe('/athletes');
    });
  });

  describe('when removing a division', () => {
    it('omits the param', () => {
      const href = buildSearchHref({ ...DEFAULT_PARAMS, division: 'RELAY_MEN' }, { division: null });

      expect(href).toBe('/athletes');
    });
  });

  describe('when sort is the default', () => {
    it('omits it', () => {
      expect(buildSearchHref({ ...DEFAULT_PARAMS, sort: 'sponsored' }, { sort: 'name' })).toBe('/athletes');
    });
  });

  it('round trips through parseSearchParams', () => {
    const params = {
      q: "o'neil",
      raceId: 'r1',
      division: 'DOUBLES_PRO_MEN' as const,
      hasOpenAuctions: true,
      sort: 'sponsored' as const,
      cursor: 'abc',
    };
    const href = buildSearchHref(params, { cursor: params.cursor });
    const parsed = parseSearchParams(new URL(href, 'http://x').searchParams);

    expect(parsed).toEqual(params);
  });
});

describe('hasActiveFilters', () => {
  it('is false for defaults and ignores q', () => {
    expect(hasActiveFilters({ ...DEFAULT_PARAMS, q: 'sam' })).toBe(false);
  });

  it.each([{ raceId: 'r1' }, { division: 'RELAY_MEN' as const }, { hasOpenAuctions: true }])(
    'is true for %o',
    (patch) => {
      expect(hasActiveFilters({ ...DEFAULT_PARAMS, ...patch })).toBe(true);
    },
  );
});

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
        new URLSearchParams(
          'q=%20sam%20&division=RELAY_MIXED&hasOpenAuctions=1&sort=soonest&order=desc&gender=mixed&raceWithinDays=90&raceId=r1&cursor=abc',
        ),
      );

      expect(parsed).toEqual({
        q: 'sam',
        raceId: 'r1',
        division: 'RELAY_MIXED',
        hasOpenAuctions: true,
        gender: 'mixed',
        raceWithinDays: 90,
        sort: 'soonest',
        order: 'desc',
        cursor: 'abc',
      });
    });

    it('accepts the literal true for hasOpenAuctions', () => {
      expect(parseSearchParams(new URLSearchParams('hasOpenAuctions=true')).hasOpenAuctions).toBe(true);
    });
  });

  describe('when values are junk', () => {
    it('drops unknown division, sort, order, gender and window', () => {
      const parsed = parseSearchParams(
        new URLSearchParams('division=NOPE&sort=trust&order=up&gender=x&raceWithinDays=45&hasOpenAuctions=false'),
      );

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

  describe('when order is omitted', () => {
    it('defaults to the sort default', () => {
      expect(parseSearchParams(new URLSearchParams('sort=sponsored')).order).toBe('desc');
      expect(parseSearchParams(new URLSearchParams('sort=soonest')).order).toBe('asc');
    });
  });
});

describe('buildSearchHref ordering', () => {
  describe('when order differs from the sort default', () => {
    it('keeps it in the url', () => {
      expect(buildSearchHref(DEFAULT_PARAMS, { order: 'desc' })).toBe('/athletes?order=desc');
    });
  });

  describe('when order equals the sort default', () => {
    it('omits it', () => {
      expect(buildSearchHref({ ...DEFAULT_PARAMS, order: 'desc' }, { order: 'asc' })).toBe('/athletes');
    });
  });

  describe('when the sort changes', () => {
    it('resets the order to the new default', () => {
      const href = buildSearchHref({ ...DEFAULT_PARAMS, order: 'desc' }, { sort: 'sponsored' });

      expect(href).toBe('/athletes?sort=sponsored');
    });
  });

  describe('when toggling the order on a paged result', () => {
    it('clears the cursor', () => {
      expect(buildSearchHref({ ...DEFAULT_PARAMS, cursor: 'abc' }, { order: 'desc' })).toBe('/athletes?order=desc');
    });
  });

  describe('when setting gender and race window', () => {
    it('adds them', () => {
      expect(buildSearchHref(DEFAULT_PARAMS, { gender: 'men', raceWithinDays: 30 })).toBe(
        '/athletes?gender=men&raceWithinDays=30',
      );
    });
  });
});

describe('buildSearchHref sort default', () => {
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
      gender: 'women' as const,
      raceWithinDays: 90 as const,
      sort: 'soonest' as const,
      order: 'desc' as const,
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

  it.each([
    { raceId: 'r1' },
    { division: 'RELAY_MEN' as const },
    { gender: 'men' as const },
    { raceWithinDays: 30 as const },
    { hasOpenAuctions: true },
  ])('is true for %o', (patch) => {
    expect(hasActiveFilters({ ...DEFAULT_PARAMS, ...patch })).toBe(true);
  });
});

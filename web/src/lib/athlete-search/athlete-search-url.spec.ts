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
          'q=%20sam%20&division=RELAY_MIXED&hasOpenAuctions=1&sort=soonest&dir=desc&gender=mixed&raceWithinDays=90&trustBand=excellent&country=es&raceId=r1&cursor=abc',
        ),
      );

      expect(parsed).toEqual({
        q: 'sam',
        raceId: 'r1',
        division: 'RELAY_MIXED',
        hasOpenAuctions: true,
        gender: 'mixed',
        raceWithinDays: 90,
        trustBand: 'excellent',
        country: 'ES',
        sort: 'soonest',
        dir: 'desc',
        cursor: 'abc',
      });
    });

    it('accepts the literal true for hasOpenAuctions', () => {
      expect(parseSearchParams(new URLSearchParams('hasOpenAuctions=true')).hasOpenAuctions).toBe(true);
    });
  });

  describe('when values are junk', () => {
    it('drops unknown division, sort, dir, gender, window and trust band', () => {
      const parsed = parseSearchParams(
        new URLSearchParams(
          'division=NOPE&sort=bogus&dir=up&gender=x&raceWithinDays=45&trustBand=elite&country=XX&hasOpenAuctions=false',
        ),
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

  describe('when dir is omitted', () => {
    it('defaults to the sort default', () => {
      expect(parseSearchParams(new URLSearchParams('sort=sponsored')).dir).toBe('desc');
      expect(parseSearchParams(new URLSearchParams('sort=soonest')).dir).toBe('asc');
      expect(parseSearchParams(new URLSearchParams('sort=trust')).dir).toBe('desc');
      expect(parseSearchParams(new URLSearchParams('sort=finish&raceId=r1')).dir).toBe('asc');
    });
  });
});

describe('finish sort needs a race', () => {
  describe('when sort=finish has a race', () => {
    it('keeps the sort', () => {
      expect(parseSearchParams(new URLSearchParams('sort=finish&raceId=r1')).sort).toBe('finish');
    });
  });

  describe('when sort=finish has no race', () => {
    it('falls back to the default sort and dir', () => {
      const parsed = parseSearchParams(new URLSearchParams('sort=finish&dir=desc'));

      expect(parsed.sort).toBe('name');
      expect(parsed.dir).toBe('asc');
    });
  });

  describe('when the race is cleared while sorting by finish', () => {
    it('resets sort and dir to the defaults', () => {
      const params = { ...DEFAULT_PARAMS, raceId: 'r1', sort: 'finish' as const, dir: 'desc' as const };

      expect(buildSearchHref(params, { raceId: null })).toBe('/athletes');
    });
  });

  describe('when the race is cleared on another sort', () => {
    it('keeps the sort and dir', () => {
      const params = { ...DEFAULT_PARAMS, raceId: 'r1', sort: 'trust' as const, dir: 'asc' as const };

      expect(buildSearchHref(params, { raceId: null })).toBe('/athletes?sort=trust&dir=asc');
    });
  });

  describe('when choosing finish with a race', () => {
    it('sets the sort with its default dir', () => {
      expect(buildSearchHref({ ...DEFAULT_PARAMS, raceId: 'r1', dir: 'desc' }, { sort: 'finish' })).toBe(
        '/athletes?raceId=r1&sort=finish',
      );
    });
  });
});

describe('buildSearchHref direction', () => {
  describe('when dir differs from the sort default', () => {
    it('keeps it in the url', () => {
      expect(buildSearchHref(DEFAULT_PARAMS, { dir: 'desc' })).toBe('/athletes?dir=desc');
    });
  });

  describe('when dir equals the sort default', () => {
    it('omits it', () => {
      expect(buildSearchHref({ ...DEFAULT_PARAMS, dir: 'desc' }, { dir: 'asc' })).toBe('/athletes');
    });
  });

  describe('when the sort changes', () => {
    it('resets the dir to the new default', () => {
      const href = buildSearchHref({ ...DEFAULT_PARAMS, dir: 'desc' }, { sort: 'sponsored' });

      expect(href).toBe('/athletes?sort=sponsored');
    });
  });

  describe('when toggling the dir on a paged result', () => {
    it('clears the cursor', () => {
      expect(buildSearchHref({ ...DEFAULT_PARAMS, cursor: 'abc' }, { dir: 'desc' })).toBe('/athletes?dir=desc');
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

describe('buildSearchHref trust band', () => {
  describe('when setting a band', () => {
    it('adds it', () => {
      expect(buildSearchHref(DEFAULT_PARAMS, { trustBand: 'good' })).toBe('/athletes?trustBand=good');
    });

    it('resets the cursor', () => {
      expect(buildSearchHref({ ...DEFAULT_PARAMS, cursor: 'abc' }, { trustBand: 'low' })).toBe(
        '/athletes?trustBand=low',
      );
    });
  });

  describe('when clearing a band', () => {
    it('omits it', () => {
      expect(buildSearchHref({ ...DEFAULT_PARAMS, trustBand: 'good' }, { trustBand: null })).toBe('/athletes');
    });
  });

  describe('when combined with gender and sort', () => {
    it('keeps all of them', () => {
      expect(
        buildSearchHref({ ...DEFAULT_PARAMS, gender: 'men', sort: 'trust', dir: 'desc' }, { trustBand: 'excellent' }),
      ).toBe('/athletes?gender=men&trustBand=excellent&sort=trust');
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
      trustBand: 'building' as const,
      country: 'ES' as const,
      sort: 'soonest' as const,
      dir: 'desc' as const,
      cursor: 'abc',
    };
    const href = buildSearchHref(params, { cursor: params.cursor });
    const parsed = parseSearchParams(new URL(href, 'http://x').searchParams);

    expect(parsed).toEqual(params);
  });
});

describe('country', () => {
  it('is included when building a href', () => {
    expect(buildSearchHref(DEFAULT_PARAMS, { country: 'FR' })).toBe('/athletes?country=FR');
  });

  describe('when null', () => {
    it('is omitted from the href', () => {
      expect(buildSearchHref({ ...DEFAULT_PARAMS, country: 'FR' }, { country: null })).toBe('/athletes');
    });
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
    { trustBand: 'low' as const },
    { hasOpenAuctions: true },
    { country: 'ES' as const },
  ])('is true for %o', (patch) => {
    expect(hasActiveFilters({ ...DEFAULT_PARAMS, ...patch })).toBe(true);
  });
});

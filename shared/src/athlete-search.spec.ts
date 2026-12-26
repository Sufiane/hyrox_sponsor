import {
  ATHLETE_SEARCH_QUERY_PATTERN,
  ATHLETE_SEARCH_GENDERS,
  ATHLETE_SEARCH_DIRS,
  ATHLETE_SEARCH_RACE_WITHIN_DAYS,
  ATHLETE_SEARCH_SORTS,
  ATHLETE_SEARCH_TRUST_BANDS,
  defaultDirFor,
  MAX_ATHLETE_SEARCH_LIMIT,
  RACE_DIVISIONS,
} from './athlete-search.ts';

describe('athlete search contract', () => {
  describe('ATHLETE_SEARCH_QUERY_PATTERN', () => {
    it.each(['Sam', "O'Neil", 'Anne-Marie', 'Jose Garcia', 'Zoë', 'J.'])('accepts %s', (value) => {
      expect(ATHLETE_SEARCH_QUERY_PATTERN.test(value)).toBe(true);
    });

    it.each(['%', 'a_b', 'sam1', 'a;b', '<b>'])('rejects %s', (value) => {
      expect(ATHLETE_SEARCH_QUERY_PATTERN.test(value)).toBe(false);
    });
  });

  it('exposes the sorts with name first', () => {
    expect(ATHLETE_SEARCH_SORTS).toEqual(['name', 'sponsored', 'soonest', 'trust', 'finish']);
  });

  it('exposes dirs, genders and race windows', () => {
    expect(ATHLETE_SEARCH_DIRS).toEqual(['asc', 'desc']);
    expect(ATHLETE_SEARCH_GENDERS).toEqual(['men', 'women', 'mixed']);
    expect(ATHLETE_SEARCH_RACE_WITHIN_DAYS).toEqual([30, 90]);
  });

  it('exposes the trust bands from lowest to highest', () => {
    expect(ATHLETE_SEARCH_TRUST_BANDS).toEqual(['low', 'building', 'good', 'excellent']);
  });

  describe('defaultDirFor', () => {
    it.each([
      ['name', 'asc'],
      ['sponsored', 'desc'],
      ['soonest', 'asc'],
      ['trust', 'desc'],
      ['finish', 'asc'],
    ] as const)('maps %s to %s', (sort, dir) => {
      expect(defaultDirFor(sort)).toBe(dir);
    });
  });

  it('caps the page size at 50', () => {
    expect(MAX_ATHLETE_SEARCH_LIMIT).toBe(50);
  });

  it('lists 12 unique divisions', () => {
    expect(new Set(RACE_DIVISIONS).size).toBe(12);
  });
});

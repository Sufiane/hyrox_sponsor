import {
  ATHLETE_SEARCH_QUERY_PATTERN,
  ATHLETE_SEARCH_SORTS,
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
    expect(ATHLETE_SEARCH_SORTS).toEqual(['name', 'sponsored']);
  });

  it('caps the page size at 50', () => {
    expect(MAX_ATHLETE_SEARCH_LIMIT).toBe(50);
  });

  it('lists 12 unique divisions', () => {
    expect(new Set(RACE_DIVISIONS).size).toBe(12);
  });
});

import {
  ATHLETE_SEARCH_QUERY_PATTERN,
  ATHLETE_SEARCH_GENDERS,
  ATHLETE_SEARCH_ORDERS,
  ATHLETE_SEARCH_RACE_WITHIN_DAYS,
  ATHLETE_SEARCH_SORTS,
  defaultOrderFor,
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
    expect(ATHLETE_SEARCH_SORTS).toEqual(['name', 'sponsored', 'soonest']);
  });

  it('exposes orders, genders and race windows', () => {
    expect(ATHLETE_SEARCH_ORDERS).toEqual(['asc', 'desc']);
    expect(ATHLETE_SEARCH_GENDERS).toEqual(['men', 'women', 'mixed']);
    expect(ATHLETE_SEARCH_RACE_WITHIN_DAYS).toEqual([30, 90]);
  });

  describe('defaultOrderFor', () => {
    it.each([
      ['name', 'asc'],
      ['sponsored', 'desc'],
      ['soonest', 'asc'],
    ] as const)('maps %s to %s', (sort, order) => {
      expect(defaultOrderFor(sort)).toBe(order);
    });
  });

  it('caps the page size at 50', () => {
    expect(MAX_ATHLETE_SEARCH_LIMIT).toBe(50);
  });

  it('lists 12 unique divisions', () => {
    expect(new Set(RACE_DIVISIONS).size).toBe(12);
  });
});

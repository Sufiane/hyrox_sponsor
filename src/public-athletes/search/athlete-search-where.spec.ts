import type { CountryCode } from '../../common/country-code';
import type { AthleteId, RaceId } from '../../common/ids';
import { PUBLIC_ENTRY_BASE } from '../../public-results/public-entry-where';
import { athleteSearchWhere, divisionsForGender, type SearchFilters } from './athlete-search-where';

describe('athleteSearchWhere', () => {
  const now = new Date('2026-12-25T10:00:00Z');
  const base: SearchFilters = {
    term: null,
    raceId: null,
    division: null,
    gender: null,
    raceWithinDays: null,
    openOnly: false,
    trustBand: null,
    country: null,
    now,
  };

  describe('when no filter is set', () => {
    it('requires an unbanned athlete with a public entry', () => {
      expect(athleteSearchWhere(base, null)).toEqual({
        AND: [{ isBanned: false }, { raceEntries: { some: PUBLIC_ENTRY_BASE } }],
      });
    });
  });

  describe('when trustBand is set', () => {
    it('leaves the prisma where unchanged', () => {
      expect(athleteSearchWhere({ ...base, trustBand: 'good' }, null)).toEqual(athleteSearchWhere(base, null));
    });
  });

  describe('when a country is set', () => {
    it('requires the athlete to be public in that country', () => {
      const where = athleteSearchWhere({ ...base, country: 'ES' as CountryCode }, null);

      expect(where.AND).toContainEqual({ countryPublic: true, country: 'ES' });
    });

    it('combines with the term filter', () => {
      const where = athleteSearchWhere({ ...base, country: 'ES' as CountryCode, term: { tokens: ['Sam'] } }, null);

      expect(where.AND).toHaveLength(4);
    });
  });

  describe('when no country is set', () => {
    it('adds no country clause', () => {
      expect(JSON.stringify(athleteSearchWhere(base, null))).not.toContain('countryPublic');
    });
  });

  describe('when division, race and open auctions are all set', () => {
    it('applies them to the same entry', () => {
      const where = athleteSearchWhere(
        { ...base, raceId: 'r1' as RaceId, division: 'SINGLE_OPEN_MEN', openOnly: true },
        null,
      );

      expect(where.AND).toContainEqual({
        raceEntries: {
          some: {
            ...PUBLIC_ENTRY_BASE,
            raceId: 'r1',
            division: 'SINGLE_OPEN_MEN',
            auctions: { some: { status: 'OPEN', closeAt: { gt: now } } },
          },
        },
      });
    });
  });

  describe('when a term has one token', () => {
    it('matches a word start case-insensitively', () => {
      const where = athleteSearchWhere({ ...base, term: { tokens: ['Sam'] } }, null);

      expect(where.AND).toContainEqual({
        OR: [{ name: { startsWith: 'Sam', mode: 'insensitive' } }, { name: { contains: ' Sam', mode: 'insensitive' } }],
      });
      expect(where.AND).toHaveLength(3);
    });
  });

  describe('when a term has several tokens', () => {
    it('requires every token to match a word start', () => {
      const where = athleteSearchWhere({ ...base, term: { tokens: ['kowal', 'sam'] } }, null);

      expect(where.AND).toContainEqual({
        OR: [
          { name: { startsWith: 'kowal', mode: 'insensitive' } },
          { name: { contains: ' kowal', mode: 'insensitive' } },
        ],
      });
      expect(where.AND).toContainEqual({
        OR: [{ name: { startsWith: 'sam', mode: 'insensitive' } }, { name: { contains: ' sam', mode: 'insensitive' } }],
      });
      expect(where.AND).toHaveLength(4);
    });
  });

  describe('when a name cursor is given', () => {
    it('continues after the name and id', () => {
      const where = athleteSearchWhere(base, { sort: 'name', dir: 'asc', value: 'Sam Kay', id: 'a1' as AthleteId });

      expect(where.AND).toContainEqual({
        OR: [{ name: { gt: 'Sam Kay' } }, { AND: [{ name: 'Sam Kay' }, { id: { gt: 'a1' } }] }],
      });
    });
  });

  describe('when a sponsored cursor is given', () => {
    it('continues below the amount then by id', () => {
      const where = athleteSearchWhere(base, { sort: 'sponsored', dir: 'desc', value: 5_000, id: 'a1' as AthleteId });

      expect(where.AND).toContainEqual({
        OR: [
          { lifetimeSponsorshipCents: { lt: 5_000 } },
          { AND: [{ lifetimeSponsorshipCents: 5_000 }, { id: { lt: 'a1' } }] },
        ],
      });
    });
  });

  describe('when a descending name cursor is given', () => {
    it('continues below the name and id', () => {
      const where = athleteSearchWhere(base, { sort: 'name', dir: 'desc', value: 'Sam Kay', id: 'a1' as AthleteId });

      expect(where.AND).toContainEqual({
        OR: [{ name: { lt: 'Sam Kay' } }, { AND: [{ name: 'Sam Kay' }, { id: { lt: 'a1' } }] }],
      });
    });
  });

  describe('when an ascending sponsored cursor is given', () => {
    it('continues above the amount then by id', () => {
      const where = athleteSearchWhere(base, { sort: 'sponsored', dir: 'asc', value: 5_000, id: 'a1' as AthleteId });

      expect(where.AND).toContainEqual({
        OR: [
          { lifetimeSponsorshipCents: { gt: 5_000 } },
          { AND: [{ lifetimeSponsorshipCents: 5_000 }, { id: { gt: 'a1' } }] },
        ],
      });
    });
  });

  describe.each([
    ['soonest', null],
    ['trust', 70],
    ['finish', 754],
  ] as const)('when a %s cursor is given', (sort, value) => {
    it('adds no clause because the sort is keyset-paged in raw sql', () => {
      const where = athleteSearchWhere(base, { sort, dir: 'asc', value, id: 'a1' as AthleteId });

      expect(where.AND).toHaveLength(2);
    });
  });

  describe('when gender is set', () => {
    it.each([
      ['men', ['SINGLE_OPEN_MEN', 'SINGLE_PRO_MEN', 'DOUBLES_OPEN_MEN', 'DOUBLES_PRO_MEN', 'RELAY_MEN']],
      ['women', ['SINGLE_OPEN_WOMEN', 'SINGLE_PRO_WOMEN', 'DOUBLES_OPEN_WOMEN', 'DOUBLES_PRO_WOMEN', 'RELAY_WOMEN']],
      ['mixed', ['DOUBLES_OPEN_MIXED', 'RELAY_MIXED']],
    ] as const)('maps %s to its divisions on the same entry', (gender, divisions) => {
      expect(divisionsForGender(gender)).toEqual(divisions);

      const where = athleteSearchWhere({ ...base, gender }, null);

      expect(where.AND).toContainEqual({
        raceEntries: { some: { ...PUBLIC_ENTRY_BASE, AND: [{ division: { in: divisions } }] } },
      });
    });

    it('keeps an explicit division alongside the gender', () => {
      const where = athleteSearchWhere({ ...base, gender: 'men', division: 'RELAY_MEN' }, null);

      expect(where.AND).toContainEqual({
        raceEntries: {
          some: { ...PUBLIC_ENTRY_BASE, division: 'RELAY_MEN', AND: [{ division: { in: divisionsForGender('men') } }] },
        },
      });
    });
  });

  describe('when raceWithinDays is set', () => {
    it('bounds the entry race date between now and now plus the days', () => {
      const where = athleteSearchWhere({ ...base, raceWithinDays: 30 }, null);

      expect(where.AND).toContainEqual({
        raceEntries: {
          some: { ...PUBLIC_ENTRY_BASE, raceDate: { gte: now, lte: new Date('2027-01-24T10:00:00Z') } },
        },
      });
    });
  });
});

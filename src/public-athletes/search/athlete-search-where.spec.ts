import type { AthleteId, RaceId } from '../../common/ids';
import { PUBLIC_ENTRY_BASE } from '../../public-results/public-entry-where';
import { athleteSearchWhere, type SearchFilters } from './athlete-search-where';

describe('athleteSearchWhere', () => {
  const now = new Date('2026-12-25T10:00:00Z');
  const base: SearchFilters = { term: null, raceId: null, division: null, openOnly: false, now };

  describe('when no filter is set', () => {
    it('requires an unbanned athlete with a public entry', () => {
      expect(athleteSearchWhere(base, null)).toEqual({
        AND: [{ isBanned: false }, { raceEntries: { some: PUBLIC_ENTRY_BASE } }],
      });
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

  describe('when a term has only a first name', () => {
    it('matches the name prefix case-insensitively', () => {
      const where = athleteSearchWhere({ ...base, term: { first: 'Sam', lastInitial: null } }, null);

      expect(where.AND).toContainEqual({ name: { startsWith: 'Sam', mode: 'insensitive' } });
      expect(where.AND).toHaveLength(3);
    });
  });

  describe('when a term has first name and initial', () => {
    it('matches the name prefix and a later word initial case-insensitively', () => {
      const where = athleteSearchWhere({ ...base, term: { first: 'Sam', lastInitial: 'K' } }, null);

      expect(where.AND).toContainEqual({ name: { startsWith: 'Sam', mode: 'insensitive' } });
      expect(where.AND).toContainEqual({ name: { contains: ' K', mode: 'insensitive' } });
    });
  });

  describe('when a name cursor is given', () => {
    it('continues after the name and id', () => {
      const where = athleteSearchWhere(base, { sort: 'name', value: 'Sam Kay', id: 'a1' as AthleteId });

      expect(where.AND).toContainEqual({
        OR: [{ name: { gt: 'Sam Kay' } }, { AND: [{ name: 'Sam Kay' }, { id: { gt: 'a1' } }] }],
      });
    });
  });

  describe('when a sponsored cursor is given', () => {
    it('continues below the amount then by id', () => {
      const where = athleteSearchWhere(base, { sort: 'sponsored', value: 5_000, id: 'a1' as AthleteId });

      expect(where.AND).toContainEqual({
        OR: [
          { lifetimeSponsorshipCents: { lt: 5_000 } },
          { AND: [{ lifetimeSponsorshipCents: 5_000 }, { id: { gt: 'a1' } }] },
        ],
      });
    });
  });
});

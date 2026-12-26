import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { AthleteId } from '../../common/ids';
import type { PrismaService } from '../../prisma/prisma.service';
import { PUBLIC_ENTRY_BASE } from '../../public-results/public-entry-where';
import { Prisma } from '@prisma/client';
import {
  ENTRY_CAP,
  ENTRY_POINTS,
  MAX_SCORE,
  MIN_SCORE,
  STRIKE_PENALTY,
  TRUST_BASE_SCORE,
} from '../../trust/trust-score-policy';
import { AthleteSearchDb, trustScoreSql, type SearchQuery } from './athlete-search.db';
import { athleteSearchWhere, type SearchFilters } from './athlete-search-where';

describe('AthleteSearchDb', () => {
  const now = new Date('2026-12-25T10:00:00Z');
  const filters: SearchFilters = {
    term: null,
    raceId: null,
    division: null,
    gender: null,
    raceWithinDays: null,
    openOnly: false,
    now,
  };
  const query: SearchQuery = { filters, after: null, sort: 'name', dir: 'asc', take: 21 };
  let prisma: DeepMockProxy<PrismaService>;
  let db: AthleteSearchDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new AthleteSearchDb(prisma);
    prisma.athlete.findMany.mockResolvedValue([]);
  });

  describe('when the sort is name', () => {
    it('orders by name then id', async () => {
      await db.searchAthletes(query);

      expect(prisma.athlete.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ orderBy: [{ name: 'asc' }, { id: 'asc' }] }),
      );
    });
  });

  describe('when the dir is descending', () => {
    it('reverses name and id', async () => {
      await db.searchAthletes({ ...query, dir: 'desc' });

      expect(prisma.athlete.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ orderBy: [{ name: 'desc' }, { id: 'desc' }] }),
      );
    });
  });

  describe('when the sort is sponsored', () => {
    it('orders by lifetime sponsorship then id in the requested direction', async () => {
      await db.searchAthletes({ ...query, sort: 'sponsored', dir: 'desc' });

      expect(prisma.athlete.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ orderBy: [{ lifetimeSponsorshipCents: 'desc' }, { id: 'desc' }] }),
      );
    });
  });

  describe.each([
    ['trust', 'desc'],
    ['finish', 'asc'],
  ] as const)('when the sort is %s', (sort, dir) => {
    beforeEach(() => {
      prisma.$queryRaw.mockResolvedValue([]);
    });

    it('pages ids with raw sql instead of prisma ordering', async () => {
      await expect(db.searchAthletes({ ...query, sort, dir })).resolves.toEqual([]);

      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
      expect(prisma.athlete.findMany).not.toHaveBeenCalled();
    });
  });

  describe('trustScoreSql', () => {
    it('binds the policy constants instead of inlining them', () => {
      const { values } = trustScoreSql(Prisma.sql`a`);

      expect(values).toEqual(
        expect.arrayContaining([MIN_SCORE, MAX_SCORE, TRUST_BASE_SCORE, ENTRY_POINTS, ENTRY_CAP, STRIKE_PENALTY]),
      );
    });
  });

  describe('when searching', () => {
    it('passes take and the built where clause', async () => {
      const after = { sort: 'name' as const, dir: 'asc' as const, value: 'Sam', id: 'a1' as AthleteId };

      await db.searchAthletes({ ...query, after });

      expect(prisma.athlete.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ take: 21, where: athleteSearchWhere(filters, after) }),
      );
    });

    it('counts upcoming public entries against the injected clock', async () => {
      await db.searchAthletes(query);

      expect(prisma.athlete.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          select: expect.objectContaining({
            _count: { select: { raceEntries: { where: { ...PUBLIC_ENTRY_BASE, raceDate: { gte: now } } } } },
          }),
        }),
      );
    });
  });

  describe('when rows come back', () => {
    beforeEach(() => {
      prisma.athlete.findMany.mockResolvedValue([
        {
          id: 'a1',
          name: 'Sam Kowalski',
          lifetimeSponsorshipCents: 1_250_000,
          _count: { raceEntries: 2 },
          raceEntries: [{ id: 'e1' }],
        },
        {
          id: 'a2',
          name: 'Jo Lee',
          lifetimeSponsorshipCents: 0,
          _count: { raceEntries: 0 },
          raceEntries: [],
        },
      ] as never);
    });

    it('maps them to records', async () => {
      await expect(db.searchAthletes(query)).resolves.toEqual([
        {
          id: 'a1',
          name: 'Sam Kowalski',
          lifetimeSponsorshipCents: 1_250_000,
          upcomingRaceCount: 2,
          hasOpenAuctions: true,
          nextRaceDate: null,
          trustScore: null,
          finishTimeSeconds: null,
        },
        {
          id: 'a2',
          name: 'Jo Lee',
          lifetimeSponsorshipCents: 0,
          upcomingRaceCount: 0,
          hasOpenAuctions: false,
          nextRaceDate: null,
          trustScore: null,
          finishTimeSeconds: null,
        },
      ]);
    });
  });
});

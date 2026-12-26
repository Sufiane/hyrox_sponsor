import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { AthleteId, RaceId } from '../../common/ids';
import type { CountryCode } from '../../common/country-code';
import type { PrismaService } from '../../prisma/prisma.service';
import { PUBLIC_ENTRY_BASE } from '../../public-results/public-entry-where';
import { Prisma } from '@prisma/client';
import {
  ENTRY_CAP,
  ENTRY_POINTS,
  MAX_SCORE,
  MIN_SCORE,
  STRIKE_PENALTY,
  TRUST_BAND_RANGES,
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
    trustBand: null,
    country: null,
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

  describe('when trustBand is null and the sort is name or sponsored', () => {
    it.each(['name', 'sponsored'] as const)('keeps %s on the prisma path', async (sort) => {
      await db.searchAthletes({ ...query, sort });

      expect(prisma.athlete.findMany).toHaveBeenCalledTimes(1);
      expect(prisma.$queryRaw).not.toHaveBeenCalled();
    });
  });

  describe('when trustBand is set', () => {
    beforeEach(() => {
      prisma.$queryRaw.mockResolvedValue([]);
    });

    it.each(['name', 'sponsored', 'soonest', 'trust', 'finish'] as const)(
      'pages %s with raw sql filtered by the band range',
      async (sort) => {
        await db.searchAthletes({
          ...query,
          sort,
          filters: { ...filters, trustBand: 'good', raceId: sort === 'finish' ? ('r1' as RaceId) : null },
        });

        const [sql] = prisma.$queryRaw.mock.calls[0] as unknown as [Prisma.Sql];

        expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
        expect(prisma.athlete.findMany).not.toHaveBeenCalled();
        expect(sql.sql).toContain('BETWEEN');
        expect(sql.values).toEqual(expect.arrayContaining([TRUST_BAND_RANGES.good.min, TRUST_BAND_RANGES.good.max]));
      },
    );

    it.each([
      ['name', 'Sam', '::text'],
      ['sponsored', 500, '::int'],
    ] as const)('casts the %s keyset value', async (sort, value, cast) => {
      const after = { sort, dir: 'asc' as const, value, id: 'a1' as AthleteId };

      await db.searchAthletes({ ...query, sort, after, filters: { ...filters, trustBand: 'low' } });

      const [sql] = prisma.$queryRaw.mock.calls[0] as unknown as [Prisma.Sql];

      expect(sql.sql).toContain(cast);
    });

    it('sorts by the name column for name', async () => {
      await db.searchAthletes({ ...query, filters: { ...filters, trustBand: 'low' } });

      const [sql] = prisma.$queryRaw.mock.calls[0] as unknown as [Prisma.Sql];

      expect(sql.sql).toContain('a.name AS sort_value');
    });

    it('sorts by the sponsorship column for sponsored', async () => {
      await db.searchAthletes({ ...query, sort: 'sponsored', filters: { ...filters, trustBand: 'low' } });

      const [sql] = prisma.$queryRaw.mock.calls[0] as unknown as [Prisma.Sql];

      expect(sql.sql).toContain('a.lifetime_sponsorship_cents AS sort_value');
    });
  });

  describe('when raw ids come back for name or sponsored with a band', () => {
    beforeEach(() => {
      prisma.$queryRaw.mockResolvedValue([
        { id: 'a2', sort_value: 'Jo Lee' },
        { id: 'a1', sort_value: 'Sam Kowalski' },
      ]);
      prisma.athlete.findMany.mockResolvedValue([
        { id: 'a1', name: 'Sam Kowalski', lifetimeSponsorshipCents: 100, _count: { raceEntries: 1 }, raceEntries: [] },
        { id: 'a2', name: 'Jo Lee', lifetimeSponsorshipCents: 200, _count: { raceEntries: 0 }, raceEntries: [] },
      ] as never);
    });

    it('hydrates in raw order without extras', async () => {
      const records = await db.searchAthletes({ ...query, filters: { ...filters, trustBand: 'good' } });

      expect(records.map((record) => record.id)).toEqual(['a2', 'a1']);
      expect(records[0]).toMatchObject({ nextRaceDate: null, trustScore: null, finishTimeSeconds: null });
    });
  });

  describe('when the select is built', () => {
    it('reads the country and the opt-in flag', async () => {
      await db.searchAthletes(query);

      expect(prisma.athlete.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ select: expect.objectContaining({ country: true, countryPublic: true }) }),
      );
    });
  });

  describe('when a country filter is set', () => {
    const country = 'ES' as CountryCode;

    describe('when the sort uses prisma ordering', () => {
      it('puts the opt-in rule in the where', async () => {
        await db.searchAthletes({ ...query, filters: { ...filters, country } });

        expect(prisma.athlete.findMany).toHaveBeenCalledWith(
          expect.objectContaining({
            where: expect.objectContaining({ AND: expect.arrayContaining([{ countryPublic: true, country }]) }),
          }),
        );
      });
    });

    describe.each([
      ['soonest', 'asc'],
      ['trust', 'desc'],
      ['finish', 'asc'],
    ] as const)('when the sort is %s', (sort, dir) => {
      beforeEach(() => {
        prisma.$queryRaw.mockResolvedValue([]);
      });

      it('puts the opt-in rule and the bound code in the raw sql', async () => {
        await db.searchAthletes({ ...query, sort, dir, filters: { ...filters, country } });

        const sql = prisma.$queryRaw.mock.calls[0][0] as Prisma.Sql;

        expect(sql.sql).toContain('a.country_public = true AND a.country = ');
        expect(sql.values).toContain('ES');
      });
    });

    describe('when no country is set', () => {
      beforeEach(() => {
        prisma.$queryRaw.mockResolvedValue([]);
      });

      it('leaves the raw sql unfiltered', async () => {
        await db.searchAthletes({ ...query, sort: 'trust', dir: 'desc' });

        const sql = prisma.$queryRaw.mock.calls[0][0] as Prisma.Sql;

        expect(sql.sql).not.toContain('country_public');
      });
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
          country: 'ES',
          countryPublic: true,
          lifetimeSponsorshipCents: 1_250_000,
          _count: { raceEntries: 2 },
          raceEntries: [{ id: 'e1' }],
        },
        {
          id: 'a2',
          name: 'Jo Lee',
          country: 'FR',
          countryPublic: false,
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
          country: 'ES',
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
          country: null,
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

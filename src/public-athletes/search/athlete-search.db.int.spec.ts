import type { RaceDivision } from '@prisma/client';
import { defaultOrderFor, type AthleteSearchOrder, type AthleteSearchSort } from '@hyrox-sponsor/shared/athlete-search';
import type { AthleteId, RaceId } from '../../common/ids';
import type { PrismaService } from '../../prisma/prisma.service';
import { createAthlete, createAuction, createRace, createRaceEntry } from '../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../testing/throwaway-database';
import { AthleteSearchDb, type AthleteSearchRecord, type SearchQuery } from './athlete-search.db';
import type { SearchCursor } from './athlete-search-cursor';
import type { SearchFilters } from './athlete-search-where';
import { parseSearchTerm } from './search-term';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const ONE_DAY_MS = 86_400_000;

describe.skipIf(!reachable)('AthleteSearchDb (postgres)', () => {
  const now = new Date();
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: AthleteSearchDb;
  let dayOffset: number;

  function filters(overrides: Partial<SearchFilters> = {}): SearchFilters {
    return {
      term: null,
      raceId: null,
      division: null,
      gender: null,
      raceWithinDays: null,
      openOnly: false,
      now,
      ...overrides,
    };
  }

  function search(overrides: Partial<SearchQuery> = {}): Promise<AthleteSearchRecord[]> {
    const sort = overrides.sort ?? 'name';

    return db.searchAthletes({
      filters: filters(),
      after: null,
      sort,
      order: defaultOrderFor(sort),
      take: 50,
      ...overrides,
    });
  }

  async function names(overrides: Partial<SearchQuery> = {}): Promise<string[]> {
    const rows = await search(overrides);

    return rows.map((row) => row.name);
  }

  async function seedEntry(
    athleteId: string,
    options: {
      status?: 'PENDING' | 'VERIFIED' | 'REJECTED';
      division?: RaceDivision;
      raceId?: string;
      raceDate?: Date;
    } = {},
  ): Promise<string> {
    dayOffset += 1;

    const raceId = options.raceId ?? (await createRace(prisma)).id;
    const entry = await createRaceEntry(prisma, {
      athleteId,
      raceId,
      verificationStatus: options.status ?? 'VERIFIED',
      division: options.division ?? 'SINGLE_OPEN_MEN',
      raceDate: options.raceDate ?? new Date(now.getTime() + 5 * ONE_DAY_MS),
      raceLocalDate: new Date(Date.UTC(2026, 10, dayOffset)),
    });

    return entry.id;
  }

  async function seedAthlete(name: string, options: { lifetimeSponsorshipCents?: number } = {}): Promise<AthleteId> {
    const athlete = await createAthlete(prisma, { name, ...options });

    await seedEntry(athlete.id);

    return athlete.id as AthleteId;
  }

  function cursorAfter(row: AthleteSearchRecord, sort: AthleteSearchSort, order: AthleteSearchOrder): SearchCursor {
    const values = {
      name: row.name,
      sponsored: row.lifetimeSponsorshipCents,
      soonest: row.nextRaceDate?.toISOString() ?? null,
    };

    return { sort, order, value: values[sort], id: row.id };
  }

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new AthleteSearchDb(prisma);
  });

  beforeEach(async () => {
    await prisma.auction.deleteMany();
    await prisma.raceEntry.deleteMany();
    await prisma.race.deleteMany();
    await prisma.athlete.deleteMany();
    dayOffset = 0;
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('visibility', () => {
    describe('when the athlete is banned', () => {
      it('excludes them', async () => {
        const banned = await createAthlete(prisma, { name: 'Banned Bob', isBanned: true });

        await seedEntry(banned.id);

        await expect(names()).resolves.toEqual([]);
      });
    });

    describe('when the athlete has no verified entry', () => {
      it('excludes them', async () => {
        const pending = await createAthlete(prisma, { name: 'Pending Pat' });
        const rejected = await createAthlete(prisma, { name: 'Rejected Rae' });
        const none = await createAthlete(prisma, { name: 'None Nina' });

        await seedEntry(pending.id, { status: 'PENDING' });
        await seedEntry(rejected.id, { status: 'REJECTED' });

        expect(none.id).toBeDefined();
        await expect(names()).resolves.toEqual([]);
      });
    });

    describe('when the athlete is not payout ready', () => {
      it('still includes them', async () => {
        await seedAthlete('Unready Una');

        await expect(names()).resolves.toEqual(['Unready Una']);
      });
    });
  });

  describe('name matching', () => {
    beforeEach(async () => {
      await seedAthlete('Sam Kowalski');
      await seedAthlete('Samantha Lee');
      await seedAthlete('Joe Kowalski');
    });

    describe('when the query is a first-name prefix', () => {
      it('matches case-insensitively', async () => {
        const found = await names({ filters: filters({ term: parseSearchTerm('SAM') }) });

        expect([...found].sort()).toEqual(['Sam Kowalski', 'Samantha Lee']);
      });
    });

    describe('when the query is a surname prefix', () => {
      it('matches the athletes with that surname', async () => {
        const found = await names({ filters: filters({ term: parseSearchTerm('kow') }) });

        expect([...found].sort()).toEqual(['Joe Kowalski', 'Sam Kowalski']);
      });
    });

    describe('when the query is a surname prefix then a first name', () => {
      it('matches regardless of word order', async () => {
        await expect(names({ filters: filters({ term: parseSearchTerm('kowal sam') }) })).resolves.toEqual([
          'Sam Kowalski',
        ]);
      });
    });

    describe('when the query is a full name', () => {
      it('matches that athlete', async () => {
        await expect(names({ filters: filters({ term: parseSearchTerm('sam kowalski') }) })).resolves.toEqual([
          'Sam Kowalski',
        ]);
      });
    });

    describe('when a token matches only mid-word', () => {
      it('returns nothing', async () => {
        await expect(names({ filters: filters({ term: parseSearchTerm('owal') }) })).resolves.toEqual([]);
      });
    });

    describe('when the query contains wildcards', () => {
      it.each(['%', 'sam_', '100%'])('rejects %s', (raw) => {
        expect(() => parseSearchTerm(raw)).toThrow('search_query_invalid');
      });
    });
  });

  describe('filters', () => {
    describe('when division and race are set', () => {
      it('applies them to the same entry', async () => {
        const raceA = await createRace(prisma);
        const raceB = await createRace(prisma);
        const split = await createAthlete(prisma, { name: 'Split Sam' });
        const exact = await createAthlete(prisma, { name: 'Exact Eli' });

        await seedEntry(split.id, { raceId: raceA.id, division: 'SINGLE_OPEN_MEN' });
        await seedEntry(split.id, { raceId: raceB.id, division: 'RELAY_MEN' });
        await seedEntry(exact.id, { raceId: raceA.id, division: 'RELAY_MEN' });

        await expect(
          names({ filters: filters({ raceId: raceA.id as RaceId, division: 'RELAY_MEN' }) }),
        ).resolves.toEqual(['Exact Eli']);
      });
    });

    describe('when only open auctions are requested', () => {
      it('counts OPEN auctions closing in the future only', async () => {
        const open = await createAthlete(prisma, { name: 'Open Olly' });
        const stale = await createAthlete(prisma, { name: 'Stale Stu' });
        const scheduled = await createAthlete(prisma, { name: 'Sched Sid' });

        await createAuction(prisma, { raceEntryId: await seedEntry(open.id) });
        await createAuction(prisma, {
          raceEntryId: await seedEntry(stale.id),
          closeAt: new Date(now.getTime() - 1_000),
        });
        await createAuction(prisma, { raceEntryId: await seedEntry(scheduled.id), status: 'SCHEDULED' });

        await expect(names({ filters: filters({ openOnly: true }) })).resolves.toEqual(['Open Olly']);
      });
    });
  });

  describe('record fields', () => {
    describe('when the athlete has upcoming and past entries and an open auction', () => {
      it('counts verified upcoming entries and flags the open auction', async () => {
        const athlete = await createAthlete(prisma, { name: 'Busy Bea', lifetimeSponsorshipCents: 4_200 });

        await seedEntry(athlete.id);
        await seedEntry(athlete.id, { raceDate: new Date(now.getTime() - 10 * ONE_DAY_MS) });
        await seedEntry(athlete.id, { status: 'PENDING' });
        await createAuction(prisma, { raceEntryId: await seedEntry(athlete.id) });

        await expect(search()).resolves.toEqual([
          expect.objectContaining({
            name: 'Busy Bea',
            lifetimeSponsorshipCents: 4_200,
            upcomingRaceCount: 2,
            hasOpenAuctions: true,
          }),
        ]);
      });
    });

    describe('when the athlete has no open auction', () => {
      it('flags none', async () => {
        await seedAthlete('Quiet Quin');

        await expect(search()).resolves.toEqual([expect.objectContaining({ hasOpenAuctions: false })]);
      });
    });
  });

  describe('gender filter', () => {
    beforeEach(async () => {
      for (const [name, division] of [
        ['Man Max', 'SINGLE_OPEN_MEN'],
        ['Woman Wen', 'SINGLE_PRO_WOMEN'],
        ['Mixed Mia', 'DOUBLES_OPEN_MIXED'],
        ['Relay Rob', 'RELAY_MEN'],
      ] as const) {
        const athlete = await createAthlete(prisma, { name });

        await seedEntry(athlete.id, { division });
      }
    });

    it.each([
      ['men', ['Man Max', 'Relay Rob']],
      ['women', ['Woman Wen']],
      ['mixed', ['Mixed Mia']],
    ] as const)('keeps only %s divisions', async (gender, expected) => {
      await expect(names({ filters: filters({ gender }) })).resolves.toEqual(expected);
    });

    describe('when gender and division are both set', () => {
      it('requires the same entry to match both', async () => {
        await expect(names({ filters: filters({ gender: 'women', division: 'RELAY_MEN' }) })).resolves.toEqual([]);
        await expect(names({ filters: filters({ gender: 'men', division: 'RELAY_MEN' }) })).resolves.toEqual([
          'Relay Rob',
        ]);
      });
    });

    describe('when the gender matches a different entry than the race', () => {
      it('does not match across entries', async () => {
        const raceA = await createRace(prisma);
        const raceB = await createRace(prisma);
        const split = await createAthlete(prisma, { name: 'Split Sue' });

        await seedEntry(split.id, { raceId: raceA.id, division: 'SINGLE_OPEN_WOMEN' });
        await seedEntry(split.id, { raceId: raceB.id, division: 'SINGLE_OPEN_MEN' });

        await expect(names({ filters: filters({ gender: 'women', raceId: raceB.id as RaceId }) })).resolves.toEqual([]);
      });
    });
  });

  describe('raceWithinDays filter', () => {
    beforeEach(async () => {
      for (const [name, days] of [
        ['Soon Sia', 10],
        ['Mid Max', 60],
        ['Far Fay', 120],
        ['Past Pam', -3],
      ] as const) {
        const athlete = await createAthlete(prisma, { name });

        await seedEntry(athlete.id, { raceDate: new Date(now.getTime() + days * ONE_DAY_MS) });
      }
    });

    it('keeps races within 30 days', async () => {
      await expect(names({ filters: filters({ raceWithinDays: 30 }) })).resolves.toEqual(['Soon Sia']);
    });

    it('keeps races within 90 days', async () => {
      await expect(names({ filters: filters({ raceWithinDays: 90 }) })).resolves.toEqual(['Mid Max', 'Soon Sia']);
    });

    describe('when another entry of the athlete matches only the race filter', () => {
      it('applies the window to the same entry', async () => {
        const race = await createRace(prisma);
        const split = await createAthlete(prisma, { name: 'Split Sid' });

        await seedEntry(split.id, { raceId: race.id, raceDate: new Date(now.getTime() + 120 * ONE_DAY_MS) });
        await seedEntry(split.id, { raceDate: new Date(now.getTime() + 5 * ONE_DAY_MS) });

        await expect(names({ filters: filters({ raceId: race.id as RaceId, raceWithinDays: 30 }) })).resolves.toEqual(
          [],
        );
      });
    });
  });

  describe('direction', () => {
    beforeEach(async () => {
      await seedAthlete('Ann Able', { lifetimeSponsorshipCents: 100 });
      await seedAthlete('Bob Best', { lifetimeSponsorshipCents: 300 });
      await seedAthlete('Cy Clark', { lifetimeSponsorshipCents: 200 });
    });

    it('reverses name order', async () => {
      await expect(names({ sort: 'name', order: 'desc' })).resolves.toEqual(['Cy Clark', 'Bob Best', 'Ann Able']);
    });

    it('sorts sponsored ascending on request', async () => {
      await expect(names({ sort: 'sponsored', order: 'asc' })).resolves.toEqual(['Ann Able', 'Cy Clark', 'Bob Best']);
    });

    it('sorts sponsored descending by default', async () => {
      await expect(names({ sort: 'sponsored' })).resolves.toEqual(['Bob Best', 'Cy Clark', 'Ann Able']);
    });
  });

  describe('soonest sort', () => {
    async function seedWithRace(name: string, days: number | null): Promise<AthleteId> {
      const athlete = await createAthlete(prisma, { name });

      if (days != null) {
        await seedEntry(athlete.id, { raceDate: new Date(now.getTime() + days * ONE_DAY_MS) });
      } else {
        await seedEntry(athlete.id, { raceDate: new Date(now.getTime() - ONE_DAY_MS) });
      }

      return athlete.id as AthleteId;
    }

    beforeEach(async () => {
      await seedWithRace('Late Lou', 40);
      await seedWithRace('Early Eli', 3);
      await seedWithRace('Never Nan', null);
      await seedWithRace('Mid Mo', 20);
    });

    it('orders by nearest upcoming race ascending with no-race athletes last', async () => {
      await expect(names({ sort: 'soonest' })).resolves.toEqual(['Early Eli', 'Mid Mo', 'Late Lou', 'Never Nan']);
    });

    it('orders descending with no-race athletes still last', async () => {
      await expect(names({ sort: 'soonest', order: 'desc' })).resolves.toEqual([
        'Late Lou',
        'Mid Mo',
        'Early Eli',
        'Never Nan',
      ]);
    });

    it('fills nextRaceDate only for athletes with an upcoming race', async () => {
      const rows = await search({ sort: 'soonest' });

      expect(rows.map((row) => row.nextRaceDate instanceof Date)).toEqual([true, true, true, false]);
    });

    describe('when an athlete has several entries', () => {
      it('uses the nearest verified upcoming one and ignores pending and past', async () => {
        const athlete = await createAthlete(prisma, { name: 'Many Mel' });

        await seedEntry(athlete.id, { raceDate: new Date(now.getTime() + 30 * ONE_DAY_MS) });
        await seedEntry(athlete.id, { raceDate: new Date(now.getTime() + 1 * ONE_DAY_MS), status: 'PENDING' });
        await seedEntry(athlete.id, { raceDate: new Date(now.getTime() - 5 * ONE_DAY_MS) });

        const rows = await search({ sort: 'soonest' });
        const many = rows.find((row) => row.name === 'Many Mel');

        expect(many?.nextRaceDate?.getTime()).toBe(now.getTime() + 30 * ONE_DAY_MS);
        expect(rows.map((row) => row.name).indexOf('Many Mel')).toBe(2);
      });
    });

    describe('when filters are set', () => {
      it('applies them to the soonest listing', async () => {
        await expect(
          names({ sort: 'soonest', filters: filters({ raceWithinDays: 30, term: parseSearchTerm('mo') }) }),
        ).resolves.toEqual(['Mid Mo']);
      });
    });

    describe('when the athlete is banned', () => {
      it('excludes them', async () => {
        const banned = await createAthlete(prisma, { name: 'Banned Ben', isBanned: true });

        await seedEntry(banned.id);

        await expect(names({ sort: 'soonest' })).resolves.not.toContain('Banned Ben');
      });
    });
  });

  describe('paging', () => {
    async function collect(sort: AthleteSearchSort, order: AthleteSearchOrder): Promise<string[]> {
      const seen: string[] = [];
      let after: SearchCursor | null = null;

      for (let guard = 0; guard < 10; guard += 1) {
        const rows: AthleteSearchRecord[] = await search({ sort, order, after, take: 2 });

        seen.push(...rows.map((row) => row.id));

        if (rows.length < 2) {
          return seen;
        }

        after = cursorAfter(rows[rows.length - 1], sort, order);
      }

      return seen;
    }

    async function everyone(sort: AthleteSearchSort, order: AthleteSearchOrder): Promise<string[]> {
      const rows = await search({ sort, order, take: 50 });

      return rows.map((row) => row.id);
    }

    beforeEach(async () => {
      for (const name of ['Dup Dan', 'Dup Dan', 'Dup Dan', 'Eve Eng', 'Eve Eng']) {
        await seedAthlete(name, { lifetimeSponsorshipCents: 1_000 });
      }
    });

    describe.each([
      ['name', 'asc'],
      ['name', 'desc'],
      ['sponsored', 'asc'],
      ['sponsored', 'desc'],
    ] as const)('when sorting by %s %s with ties', (sort, order) => {
      it('returns every athlete exactly once in order', async () => {
        const seen = await collect(sort, order);

        expect(seen).toHaveLength(5);
        expect(new Set(seen).size).toBe(5);
        expect(seen).toEqual(await everyone(sort, order));
      });
    });

    describe.each(['asc', 'desc'] as const)('when sorting by soonest %s with tied dates and a null group', (order) => {
      beforeEach(async () => {
        const sharedDate = new Date(now.getTime() + 7 * ONE_DAY_MS);

        for (const name of ['Tie One', 'Tie Two', 'Tie Three']) {
          const athlete = await createAthlete(prisma, { name });

          await seedEntry(athlete.id, { raceDate: sharedDate });
        }

        for (const name of ['Past One', 'Past Two', 'Past Three']) {
          const athlete = await createAthlete(prisma, { name });

          await seedEntry(athlete.id, { raceDate: new Date(now.getTime() - ONE_DAY_MS) });
        }
      });

      it('returns every athlete exactly once in order', async () => {
        const seen = await collect('soonest', order);

        expect(seen).toHaveLength(11);
        expect(new Set(seen).size).toBe(11);
        expect(seen).toEqual(await everyone('soonest', order));
      });
    });
  });
});

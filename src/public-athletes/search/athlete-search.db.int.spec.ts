import type { RaceDivision } from '@prisma/client';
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
    return { term: null, raceId: null, division: null, openOnly: false, now, ...overrides };
  }

  function search(overrides: Partial<SearchQuery> = {}): Promise<AthleteSearchRecord[]> {
    return db.searchAthletes({ filters: filters(), after: null, sort: 'name', take: 50, ...overrides });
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

  function cursorAfter(row: AthleteSearchRecord, sort: 'name' | 'sponsored'): SearchCursor {
    return { sort, value: sort === 'name' ? row.name : row.lifetimeSponsorshipCents, id: row.id };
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

  describe('paging', () => {
    async function collect(sort: 'name' | 'sponsored'): Promise<string[]> {
      const seen: string[] = [];
      let after: SearchCursor | null = null;

      for (let guard = 0; guard < 10; guard += 1) {
        const rows: AthleteSearchRecord[] = await search({ sort, after, take: 2 });

        seen.push(...rows.map((row) => row.id));

        if (rows.length < 2) {
          return seen;
        }

        after = cursorAfter(rows[rows.length - 1], sort);
      }

      return seen;
    }

    beforeEach(async () => {
      for (const name of ['Dup Dan', 'Dup Dan', 'Dup Dan', 'Eve Eng', 'Eve Eng']) {
        await seedAthlete(name, { lifetimeSponsorshipCents: 1_000 });
      }
    });

    describe('when sorting by name with tied names', () => {
      it('returns every athlete exactly once', async () => {
        const seen = await collect('name');

        expect(seen).toHaveLength(5);
        expect(new Set(seen).size).toBe(5);
      });
    });

    describe('when sorting by sponsored with tied amounts', () => {
      it('returns every athlete exactly once', async () => {
        const seen = await collect('sponsored');

        expect(seen).toHaveLength(5);
        expect(new Set(seen).size).toBe(5);
      });
    });
  });
});

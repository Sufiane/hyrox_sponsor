import { Prisma, type BodyZone, type RaceDivision } from '@prisma/client';
import {
  ATHLETE_SEARCH_DIRS,
  ATHLETE_SEARCH_SORTS,
  ATHLETE_SEARCH_TRUST_BANDS,
  defaultDirFor,
  type AthleteSearchBand,
  type AthleteSearchDir,
  type AthleteSearchSort,
} from '@hyrox-sponsor/shared/athlete-search';
import { countryCode } from '../../common/country-code';
import { athleteId, type AthleteId, type RaceId } from '../../common/ids';
import { trustScore } from '../../common/trust-score';
import { bandFor, computeTrustScore } from '../../trust/trust-score-policy';
import { TrustSignalsDb } from '../../trust/trust-signals.db';
import type { PrismaService } from '../../prisma/prisma.service';
import { createAthlete, createAuction, createRace, createRaceEntry } from '../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../testing/throwaway-database';
import { AthleteSearchDb, trustScoreSql, type AthleteSearchRecord, type SearchQuery } from './athlete-search.db';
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
      trustBand: null,
      country: null,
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
      dir: defaultDirFor(sort),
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

  function seedResult(
    raceEntryId: string,
    status: 'VERIFIED' | 'PENDING',
    finishTimeSeconds: number,
  ): Promise<unknown> {
    return prisma.raceResult.create({
      data: {
        raceEntryId,
        finishTimeSeconds,
        proofPhotoKey: 'key',
        status,
        submittedAt: new Date(),
        ...(status === 'VERIFIED' ? { reviewedBy: 'staff-1', reviewedAt: new Date() } : {}),
      },
    });
  }

  async function seedAthlete(name: string, options: { lifetimeSponsorshipCents?: number } = {}): Promise<AthleteId> {
    const athlete = await createAthlete(prisma, { name, ...options });

    await seedEntry(athlete.id);

    return athlete.id as AthleteId;
  }

  function cursorAfter(row: AthleteSearchRecord, sort: AthleteSearchSort, dir: AthleteSearchDir): SearchCursor {
    const values = {
      name: row.name,
      sponsored: row.lifetimeSponsorshipCents,
      soonest: row.nextRaceDate?.toISOString() ?? null,
      trust: row.trustScore,
      finish: row.finishTimeSeconds,
    };

    return { sort, dir, value: values[sort], id: row.id };
  }

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new AthleteSearchDb(prisma);
  });

  beforeEach(async () => {
    await prisma.strike.deleteMany();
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

  describe('country filter', () => {
    const SORTS: AthleteSearchSort[] = ['name', 'sponsored', 'soonest', 'trust', 'finish'];
    let raceId: RaceId;
    let optedIn: AthleteId;
    let optedInToo: AthleteId;
    let hidden: AthleteId;
    let noCountry: AthleteId;
    let french: AthleteId;

    async function seedCountryAthlete(
      name: string,
      data: { country?: string; countryPublic?: boolean; isBanned?: boolean },
    ): Promise<AthleteId> {
      const athlete = await createAthlete(prisma, { name, ...data });
      const entryId = await seedEntry(athlete.id, { raceId });

      await seedResult(entryId, 'VERIFIED', 4_000 + name.length);

      return athlete.id as AthleteId;
    }

    function spain(overrides: Partial<SearchQuery> = {}): Promise<AthleteSearchRecord[]> {
      return search({ filters: filters({ country: countryCode('es'), raceId }), ...overrides });
    }

    beforeEach(async () => {
      raceId = (await createRace(prisma)).id as RaceId;
      optedIn = await seedCountryAthlete('Anna Opted', { country: 'ES', countryPublic: true });
      optedInToo = await seedCountryAthlete('Bea Opted', { country: 'ES', countryPublic: true });
      hidden = await seedCountryAthlete('Cara Private', { country: 'ES', countryPublic: false });
      noCountry = await seedCountryAthlete('Dora None', {});
      french = await seedCountryAthlete('Elsa French', { country: 'FR', countryPublic: true });
      await seedCountryAthlete('Fay Banned', { country: 'ES', countryPublic: true, isBanned: true });
    });

    describe.each(SORTS)('when the sort is %s', (sort) => {
      it('returns only opted-in athletes from that country', async () => {
        const rows = await spain({ sort, dir: defaultDirFor(sort) });

        expect(rows.map((row) => row.id).sort()).toEqual([optedIn, optedInToo].sort());
        expect(rows.every((row) => row.country === 'ES')).toBe(true);
      });

      it('pages without duplicates or gaps', async () => {
        const dir = defaultDirFor(sort);
        const first = await spain({ sort, dir, take: 1 });
        const second = await spain({ sort, dir, take: 1, after: cursorAfter(first[0], sort, dir) });
        const third = await spain({ sort, dir, take: 1, after: cursorAfter(second[0], sort, dir) });

        expect([...first, ...second].map((row) => row.id).sort()).toEqual([optedIn, optedInToo].sort());
        expect(third).toEqual([]);
      });
    });

    describe('when no country filter is set', () => {
      it('shows the country only for opted-in athletes', async () => {
        const rows = await search({ filters: filters({ raceId }) });
        const byId = new Map(rows.map((row) => [row.id, row.country]));

        expect(byId.get(optedIn)).toBe('ES');
        expect(byId.get(french)).toBe('FR');
        expect(byId.get(hidden)).toBeNull();
        expect(byId.get(noCountry)).toBeNull();
      });
    });

    describe('when filtering by the country of a private athlete', () => {
      it('does not return them or reveal them', async () => {
        const rows = await spain();

        expect(rows.map((row) => row.id)).not.toContain(hidden);
      });
    });

    describe('when the filter is combined with a term', () => {
      it('still requires the opt-in', async () => {
        const rows = await spain({ filters: filters({ country: countryCode('ES'), term: parseSearchTerm('cara') }) });

        expect(rows).toEqual([]);
      });
    });

    describe('when a private athlete opts in', () => {
      it('starts matching the filter', async () => {
        await prisma.athlete.update({ where: { id: hidden }, data: { countryPublic: true } });

        const rows = await spain();

        expect(rows.map((row) => row.id)).toContain(hidden);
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
      await expect(names({ sort: 'name', dir: 'desc' })).resolves.toEqual(['Cy Clark', 'Bob Best', 'Ann Able']);
    });

    it('sorts sponsored ascending on request', async () => {
      await expect(names({ sort: 'sponsored', dir: 'asc' })).resolves.toEqual(['Ann Able', 'Cy Clark', 'Bob Best']);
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
      await expect(names({ sort: 'soonest', dir: 'desc' })).resolves.toEqual([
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

  const ZONES: BodyZone[] = [
    'LEFT_PEC',
    'RIGHT_PEC',
    'UPPER_BACK',
    'LOWER_BACK',
    'LEFT_ARM',
    'RIGHT_ARM',
    'LEFT_THIGH',
  ];

  type Profile = {
    entries?: number;
    pendingEntries?: number;
    results?: number;
    pendingResults?: number;
    completedSponsorships?: number;
    refundedSponsorships?: number;
    strikes?: (boolean | null)[];
    banned?: boolean;
    firstRaceId?: string;
  };

  async function seedProfile(name: string, profile: Profile = {}): Promise<AthleteId> {
    const athlete = await createAthlete(prisma, { name, isBanned: profile.banned ?? false });
    const entryIds: string[] = [];

    for (let i = 0; i < (profile.entries ?? 0); i += 1) {
      const firstRace = i === 0 ? profile.firstRaceId : undefined;

      entryIds.push(await seedEntry(athlete.id, { raceId: firstRace }));
    }

    for (let i = 0; i < (profile.pendingEntries ?? 0); i += 1) {
      await seedEntry(athlete.id, { status: 'PENDING' });
    }

    for (let i = 0; i < (profile.results ?? 0); i += 1) {
      await seedResult(entryIds[i], 'VERIFIED', 4_000 + i);
    }

    for (let i = 0; i < (profile.pendingResults ?? 0); i += 1) {
      await seedResult(entryIds[(profile.results ?? 0) + i], 'PENDING', 4_500);
    }

    for (let i = 0; i < (profile.completedSponsorships ?? 0); i += 1) {
      await createAuction(prisma, { raceEntryId: entryIds[0], zone: ZONES[i], outcome: 'COMPLETED' });
    }

    for (let i = 0; i < (profile.refundedSponsorships ?? 0); i += 1) {
      await createAuction(prisma, {
        raceEntryId: entryIds[0],
        zone: ZONES[(profile.completedSponsorships ?? 0) + i],
        outcome: 'REFUNDED',
      });
    }

    for (const excludedFromCount of profile.strikes ?? []) {
      await prisma.strike.create({ data: { athleteId: athlete.id, reason: 'test', excludedFromCount } });
    }

    return athlete.id as AthleteId;
  }

  describe('trust sort', () => {
    describe('score parity with computeTrustScore', () => {
      const EXPECTED: Record<string, number> = {
        Blank: 50,
        'Pending Only': 55,
        'Entries Capped': 65,
        'Results Capped': 75,
        'Sponsorships Capped': 80,
        'Maxed Out': 100,
        'Clamped Low': 0,
        'Strike Mix': 15,
        'Banned Ben': 0,
      };

      it('matches the policy for every athlete', async () => {
        await seedProfile('Blank');
        await seedProfile('Pending Only', { entries: 1, pendingEntries: 2, results: 0, pendingResults: 1 });
        await seedProfile('Entries Capped', { entries: 4 });
        await seedProfile('Results Capped', { entries: 3, results: 3 });
        await seedProfile('Sponsorships Capped', { entries: 1, completedSponsorships: 6, refundedSponsorships: 1 });
        await seedProfile('Maxed Out', { entries: 3, results: 2, completedSponsorships: 5 });
        await seedProfile('Clamped Low', { entries: 1, strikes: [null, false, null, false] });
        await seedProfile('Strike Mix', { entries: 1, strikes: [true, false, null] });
        await seedProfile('Banned Ben', { entries: 3, results: 2, banned: true });

        const athletes = await prisma.athlete.findMany({ select: { id: true, name: true } });
        const signals = await new TrustSignalsDb(prisma).loadSignalsBatch(athletes.map((row) => athleteId(row.id)));
        const rows = await prisma.$queryRaw<{ id: string; score: number }[]>(
          Prisma.sql`SELECT a.id AS id, ${trustScoreSql(Prisma.sql`a`)} AS score FROM athletes a`,
        );

        expect(rows).toHaveLength(athletes.length);

        for (const row of rows) {
          const athlete = athletes.find((candidate) => candidate.id === row.id);
          const policy = computeTrustScore(
            signals.get(athleteId(row.id)) as NonNullable<ReturnType<typeof signals.get>>,
          );

          expect(row.score).toBe(policy.score);
          expect(row.score).toBe(EXPECTED[athlete?.name ?? '']);
        }
      });
    });

    describe('ordering', () => {
      beforeEach(async () => {
        await seedProfile('Low Lia', { entries: 1, strikes: [null] });
        await seedProfile('High Hal', { entries: 3, results: 2 });
        await seedProfile('Mid Max', { entries: 2 });
        await seedProfile('Banned Bo', { entries: 3, banned: true });
      });

      it('orders by score descending by default and excludes banned athletes', async () => {
        await expect(names({ sort: 'trust' })).resolves.toEqual(['High Hal', 'Mid Max', 'Low Lia']);
      });

      it('orders ascending on request', async () => {
        await expect(names({ sort: 'trust', dir: 'asc' })).resolves.toEqual(['Low Lia', 'Mid Max', 'High Hal']);
      });

      it('fills trustScore on the record', async () => {
        const rows = await search({ sort: 'trust' });

        expect(rows.map((row) => row.trustScore)).toEqual([75, 60, 35]);
      });

      describe('when filters are set', () => {
        it('applies them to the trust listing', async () => {
          await expect(names({ sort: 'trust', filters: filters({ term: parseSearchTerm('mid') }) })).resolves.toEqual([
            'Mid Max',
          ]);
        });
      });
    });
  });

  describe('trustBand filter', () => {
    const PROFILES: [string, number, Profile][] = [
      ['Aria Fifteen', 15, { entries: 1, strikes: [null, null] }],
      ['Bela Twenty', 20, { entries: 2, strikes: [null, null] }],
      ['Cara Twentyfive', 25, { entries: 3, strikes: [null, null] }],
      ['Dana Fiftyfive', 55, { entries: 1 }],
      ['Eli Sixty', 60, { entries: 2 }],
      ['Finn Eighty', 80, { entries: 3, results: 2, completedSponsorships: 1 }],
      ['Gus Eightyfive', 85, { entries: 3, results: 2, completedSponsorships: 2 }],
      ['Hana Hundred', 100, { entries: 3, results: 2, completedSponsorships: 5 }],
    ];
    const BAND_NAMES: Record<AthleteSearchBand, string[]> = {
      low: ['Aria Fifteen', 'Bela Twenty'],
      building: ['Cara Twentyfive', 'Dana Fiftyfive'],
      good: ['Eli Sixty', 'Finn Eighty'],
      excellent: ['Gus Eightyfive', 'Hana Hundred'],
    };
    let sharedRace: RaceId;

    beforeEach(async () => {
      sharedRace = (await createRace(prisma)).id as RaceId;

      for (const [index, [name, , profile]] of PROFILES.entries()) {
        const id = await seedProfile(name, { ...profile, firstRaceId: sharedRace });

        await prisma.athlete.update({ where: { id }, data: { lifetimeSponsorshipCents: (index % 3) * 1_000 } });
      }

      await seedProfile('Ivan Banned', { entries: 3, results: 2, completedSponsorships: 5, banned: true });
    });

    function bandOf(name: string): AthleteSearchBand | undefined {
      return ATHLETE_SEARCH_TRUST_BANDS.find((band) => BAND_NAMES[band].includes(name));
    }

    it('seeds the expected scores and bands', () => {
      for (const [name, score] of PROFILES) {
        expect(bandOf(name)).toBe(bandFor(trustScore(score)));
      }
    });

    describe.each(ATHLETE_SEARCH_TRUST_BANDS)('when the band is %s', (band) => {
      it('returns only athletes in range', async () => {
        const result = await names({ filters: filters({ trustBand: band }) });

        expect([...result].sort()).toEqual([...BAND_NAMES[band]].sort());
      });
    });

    describe('when the band is excellent', () => {
      it('never returns the banned athlete', async () => {
        await expect(names({ filters: filters({ trustBand: 'excellent' }) })).resolves.not.toContain('Ivan Banned');
      });
    });

    describe('when the band is low', () => {
      it('never returns the banned athlete although its score is 0', async () => {
        await expect(names({ filters: filters({ trustBand: 'low' }) })).resolves.not.toContain('Ivan Banned');
      });
    });

    describe('when combined with a name term', () => {
      it('applies both', async () => {
        await expect(
          names({ filters: filters({ trustBand: 'good', term: parseSearchTerm('sixty') }) }),
        ).resolves.toEqual(['Eli Sixty']);
        await expect(
          names({ filters: filters({ trustBand: 'low', term: parseSearchTerm('sixty') }) }),
        ).resolves.toEqual([]);
      });
    });

    describe('when combined with a division', () => {
      it('applies both', async () => {
        const matching = await names({ filters: filters({ trustBand: 'good', division: 'SINGLE_OPEN_MEN' }) });
        const other = await names({ filters: filters({ trustBand: 'good', division: 'SINGLE_OPEN_WOMEN' }) });

        expect([...matching].sort()).toEqual(['Eli Sixty', 'Finn Eighty']);
        expect(other).toEqual([]);
      });
    });

    describe('when combined with open auctions', () => {
      it('applies both', async () => {
        const finn = await prisma.raceEntry.findFirstOrThrow({ where: { athlete: { name: 'Finn Eighty' } } });

        await createAuction(prisma, { raceEntryId: finn.id, zone: 'RIGHT_ARM' });

        await expect(names({ filters: filters({ trustBand: 'good', openOnly: true }) })).resolves.toEqual([
          'Finn Eighty',
        ]);
        await expect(names({ filters: filters({ trustBand: 'low', openOnly: true }) })).resolves.toEqual([]);
      });
    });

    describe('when sorting by trust', () => {
      it('orders by score and fills trustScore', async () => {
        const rows = await search({ sort: 'trust', filters: filters({ trustBand: 'good' }) });

        expect(rows.map((row) => row.name)).toEqual(['Finn Eighty', 'Eli Sixty']);
        expect(rows.map((row) => row.trustScore)).toEqual([80, 60]);
      });
    });

    describe('when no athlete is in the band', () => {
      it('returns an empty list', async () => {
        await prisma.athlete.updateMany({ where: { name: { in: BAND_NAMES.excellent } }, data: { isBanned: true } });

        await expect(names({ filters: filters({ trustBand: 'excellent' }) })).resolves.toEqual([]);
      });
    });

    describe('paging', () => {
      function sortFilters(sort: AthleteSearchSort, trustBand: AthleteSearchBand | null): SearchFilters {
        return filters({ trustBand, raceId: sort === 'finish' ? sharedRace : null });
      }

      async function walk(
        sort: AthleteSearchSort,
        dir: AthleteSearchDir,
        band: AthleteSearchBand,
        take: number,
      ): Promise<string[]> {
        const seen: string[] = [];
        let after: SearchCursor | null = null;

        for (let guard = 0; guard < 20; guard += 1) {
          const rows: AthleteSearchRecord[] = await search({
            sort,
            dir,
            after,
            take,
            filters: sortFilters(sort, band),
          });

          seen.push(...rows.map((row) => row.name));

          if (rows.length < take) {
            return seen;
          }

          after = cursorAfter(rows[rows.length - 1], sort, dir);
        }

        return seen;
      }

      async function unfilteredInBand(
        sort: AthleteSearchSort,
        dir: AthleteSearchDir,
        band: AthleteSearchBand,
      ): Promise<string[]> {
        const rows = await search({ sort, dir, take: 50, filters: sortFilters(sort, null) });

        return rows.map((row) => row.name).filter((name) => bandOf(name) === band);
      }

      describe.each(ATHLETE_SEARCH_SORTS)('when sorting by %s', (sort) => {
        describe.each(ATHLETE_SEARCH_DIRS)('and dir %s', (dir) => {
          describe.each([1, 2])('with take %i', (take) => {
            it.each(ATHLETE_SEARCH_TRUST_BANDS)('walks band %s like the unfiltered listing', async (band) => {
              const seen = await walk(sort, dir, band, take);

              expect(new Set(seen).size).toBe(seen.length);
              expect(seen).toEqual(await unfilteredInBand(sort, dir, band));
              expect(seen).toHaveLength(BAND_NAMES[band].length);
            });
          });
        });
      });
    });
  });

  describe('finish sort', () => {
    let race: RaceId;

    async function seedFinisher(
      name: string,
      seconds: number | null,
      status: 'VERIFIED' | 'PENDING' = 'VERIFIED',
    ): Promise<AthleteId> {
      const athlete = await createAthlete(prisma, { name });
      const entryId = await seedEntry(athlete.id, { raceId: race });

      if (seconds != null) {
        await seedResult(entryId, status, seconds);
      }

      return athlete.id as AthleteId;
    }

    function finishFilters(): SearchFilters {
      return filters({ raceId: race });
    }

    beforeEach(async () => {
      race = (await createRace(prisma)).id as RaceId;
      await seedFinisher('Slow Sue', 5_400);
      await seedFinisher('Fast Fay', 3_600);
      await seedFinisher('Mid Meg', 4_500);
      await seedFinisher('Pending Pia', 3_000, 'PENDING');
      await seedFinisher('No Result Ned', null);
    });

    it('orders by finish time ascending with athletes lacking an official result last', async () => {
      const ordered = await names({ sort: 'finish', filters: finishFilters() });

      expect(ordered.slice(0, 3)).toEqual(['Fast Fay', 'Mid Meg', 'Slow Sue']);
      expect([...ordered.slice(3)].sort()).toEqual(['No Result Ned', 'Pending Pia']);
    });

    it('orders descending with athletes lacking a result still last', async () => {
      const ordered = await names({ sort: 'finish', dir: 'desc', filters: finishFilters() });

      expect(ordered.slice(0, 3)).toEqual(['Slow Sue', 'Mid Meg', 'Fast Fay']);
      expect([...ordered.slice(3)].sort()).toEqual(['No Result Ned', 'Pending Pia']);
    });

    it('fills finishTimeSeconds only for athletes with an official result', async () => {
      const rows = await search({ sort: 'finish', filters: finishFilters() });

      expect(rows.map((row) => row.finishTimeSeconds)).toEqual([3_600, 4_500, 5_400, null, null]);
    });

    describe('when an athlete has a result only in another race', () => {
      it('places them in the no-result group', async () => {
        const athlete = await createAthlete(prisma, { name: 'Other Race Ora' });
        const otherEntry = await seedEntry(athlete.id);

        await seedEntry(athlete.id, { raceId: race });
        await seedResult(otherEntry, 'VERIFIED', 3_000);

        const rows = await search({ sort: 'finish', filters: finishFilters() });

        expect(rows.find((row) => row.name === 'Other Race Ora')?.finishTimeSeconds).toBeNull();
      });
    });

    describe('when the finisher is banned', () => {
      it('excludes them', async () => {
        const banned = await createAthlete(prisma, { name: 'Banned Bea', isBanned: true });

        await seedResult(await seedEntry(banned.id, { raceId: race }), 'VERIFIED', 2_000);

        await expect(names({ sort: 'finish', filters: finishFilters() })).resolves.not.toContain('Banned Bea');
      });
    });
  });

  describe('paging', () => {
    async function collect(sort: AthleteSearchSort, dir: AthleteSearchDir): Promise<string[]> {
      const seen: string[] = [];
      let after: SearchCursor | null = null;

      for (let guard = 0; guard < 10; guard += 1) {
        const rows: AthleteSearchRecord[] = await search({ sort, dir, after, take: 2 });

        seen.push(...rows.map((row) => row.id));

        if (rows.length < 2) {
          return seen;
        }

        after = cursorAfter(rows[rows.length - 1], sort, dir);
      }

      return seen;
    }

    async function everyone(sort: AthleteSearchSort, dir: AthleteSearchDir): Promise<string[]> {
      const rows = await search({ sort, dir, take: 50 });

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
    ] as const)('when sorting by %s %s with ties', (sort, dir) => {
      it('returns every athlete exactly once in order', async () => {
        const seen = await collect(sort, dir);

        expect(seen).toHaveLength(5);
        expect(new Set(seen).size).toBe(5);
        expect(seen).toEqual(await everyone(sort, dir));
      });
    });

    describe.each(['asc', 'desc'] as const)('when sorting by soonest %s with tied dates and a null group', (dir) => {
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
        const seen = await collect('soonest', dir);

        expect(seen).toHaveLength(11);
        expect(new Set(seen).size).toBe(11);
        expect(seen).toEqual(await everyone('soonest', dir));
      });
    });
    describe.each(['asc', 'desc'] as const)('when sorting by trust %s with tied scores', (dir) => {
      beforeEach(async () => {
        await prisma.athlete.updateMany({ data: { isBanned: true } });

        for (const name of ['Trust One', 'Trust Two', 'Trust Three', 'Trust Four']) {
          await seedAthlete(name);
        }

        const extra = await createAthlete(prisma, { name: 'Trust Extra' });

        await seedEntry(extra.id);
        await seedEntry(extra.id);
        await prisma.athlete.updateMany({ where: { name: { startsWith: 'Trust' } }, data: { isBanned: false } });
      });

      it('returns every athlete exactly once in order', async () => {
        const seen = await collect('trust', dir);

        expect(seen).toHaveLength(5);
        expect(new Set(seen).size).toBe(5);
        expect(seen).toEqual(await everyone('trust', dir));
      });
    });

    describe.each(['asc', 'desc'] as const)('when sorting by finish %s with tied times and a null group', (dir) => {
      let raceForFinish: RaceId;

      beforeEach(async () => {
        await prisma.athlete.updateMany({ data: { isBanned: true } });
        raceForFinish = (await createRace(prisma)).id as RaceId;

        for (const [name, seconds] of [
          ['Tied One', 4_000],
          ['Tied Two', 4_000],
          ['Tied Three', 4_000],
          ['Solo Sam', 3_500],
          ['Bare One', null],
          ['Bare Two', null],
          ['Bare Three', null],
        ] as const) {
          const athlete = await createAthlete(prisma, { name });
          const entryId = await seedEntry(athlete.id, { raceId: raceForFinish });

          if (seconds != null) {
            await seedResult(entryId, 'VERIFIED', seconds);
          }
        }
      });

      it('returns every athlete exactly once in order', async () => {
        const finishFilters = filters({ raceId: raceForFinish });
        const seen: string[] = [];
        let after: SearchCursor | null = null;

        for (let guard = 0; guard < 10; guard += 1) {
          const rows: AthleteSearchRecord[] = await search({
            sort: 'finish',
            dir,
            filters: finishFilters,
            after,
            take: 2,
          });

          seen.push(...rows.map((row) => row.id));

          if (rows.length < 2) {
            break;
          }

          after = cursorAfter(rows[rows.length - 1], 'finish', dir);
        }

        const all = await search({ sort: 'finish', dir, filters: finishFilters, take: 50 });

        expect(seen).toHaveLength(7);
        expect(new Set(seen).size).toBe(7);
        expect(seen).toEqual(all.map((row) => row.id));
      });
    });
  });
});

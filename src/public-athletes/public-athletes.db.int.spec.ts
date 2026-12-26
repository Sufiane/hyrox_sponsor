import type { AthleteId } from '../common/ids';
import type { PrismaService } from '../prisma/prisma.service';
import { createAthlete, createRace, createRaceEntry } from '../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../testing/throwaway-database';
import { PublicAthletesDb } from './public-athletes.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);

describe.skipIf(!reachable)('PublicAthletesDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: PublicAthletesDb;
  let target: AthleteId;
  let other: AthleteId;
  let dayOffset: number;

  async function seedEntry(
    athleteId: AthleteId,
    verificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED' = 'VERIFIED',
    raceDate?: Date,
  ): Promise<string> {
    dayOffset += 1;

    const race = await createRace(prisma, raceDate ? { date: raceDate } : {});
    const entry = await createRaceEntry(prisma, {
      athleteId,
      raceId: race.id,
      verificationStatus,
      raceLocalDate: new Date(Date.UTC(2026, 10, dayOffset)),
    });

    return entry.id;
  }

  function seedResult(raceEntryId: string, status: 'PENDING' | 'VERIFIED' | 'REJECTED'): Promise<unknown> {
    const reviewed = status === 'PENDING' ? {} : { reviewedBy: 'staff-1', reviewedAt: new Date() };
    const rejection = status === 'REJECTED' ? { rejectionReason: 'unreadable' } : {};

    return prisma.raceResult.create({
      data: {
        raceEntryId,
        finishTimeSeconds: 4_000,
        proofPhotoKey: 'key',
        status,
        submittedAt: new Date(),
        ...reviewed,
        ...rejection,
      },
    });
  }

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new PublicAthletesDb(prisma);
  });

  beforeEach(async () => {
    await prisma.raceResult.deleteMany();
    await prisma.raceEntry.deleteMany();
    await prisma.race.deleteMany();
    await prisma.athlete.deleteMany();

    target = (await createAthlete(prisma, { name: 'Sam Kowalski', lifetimeSponsorshipCents: 250_000 })).id as AthleteId;
    other = (await createAthlete(prisma)).id as AthleteId;
    dayOffset = 0;
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when the athlete id is unknown', () => {
    it('returns null', async () => {
      await expect(db.findProfile('missing' as AthleteId, 51)).resolves.toBeNull();
    });
  });

  describe('when the athlete is banned', () => {
    it('returns null', async () => {
      await seedEntry(target);
      await prisma.athlete.update({ where: { id: target }, data: { isBanned: true } });

      await expect(db.findProfile(target, 51)).resolves.toBeNull();
    });
  });

  describe('when the athlete has entries in several states', () => {
    it('returns only the verified entries of that athlete', async () => {
      await seedEntry(target, 'VERIFIED');
      await seedEntry(target, 'PENDING');
      await seedEntry(target, 'REJECTED');
      await seedEntry(other, 'VERIFIED');

      const profile = await db.findProfile(target, 51);

      expect(profile?.entries).toHaveLength(1);
    });

    it('returns the name and lifetime total', async () => {
      await seedEntry(target);

      await expect(db.findProfile(target, 51)).resolves.toMatchObject({
        name: 'Sam Kowalski',
        lifetimeSponsorshipCents: 250_000,
      });
    });
  });

  describe('when the athlete has a country', () => {
    beforeEach(async () => {
      await seedEntry(target);
    });

    describe('when they opted in', () => {
      it('returns it', async () => {
        await prisma.athlete.update({ where: { id: target }, data: { country: 'ES', countryPublic: true } });

        await expect(db.findProfile(target, 51)).resolves.toMatchObject({ country: 'ES' });
      });
    });

    describe('when they did not opt in', () => {
      it('hides it', async () => {
        await prisma.athlete.update({ where: { id: target }, data: { country: 'ES', countryPublic: false } });

        await expect(db.findProfile(target, 51)).resolves.toMatchObject({ country: null });
      });
    });

    describe('when they have no country', () => {
      it('returns null', async () => {
        await expect(db.findProfile(target, 51)).resolves.toMatchObject({ country: null });
      });
    });
  });

  describe('when the athlete has only unverified entries', () => {
    it('returns the profile with no entries', async () => {
      await seedEntry(target, 'PENDING');

      await expect(db.findProfile(target, 51)).resolves.toMatchObject({ entries: [] });
    });
  });

  describe('when results exist in several statuses', () => {
    it('maps verified, pending, rejected and missing results', async () => {
      await seedResult(await seedEntry(target, 'VERIFIED', new Date('2026-01-01T10:00:00Z')), 'VERIFIED');
      await seedResult(await seedEntry(target, 'VERIFIED', new Date('2026-02-01T10:00:00Z')), 'PENDING');
      await seedResult(await seedEntry(target, 'VERIFIED', new Date('2026-03-01T10:00:00Z')), 'REJECTED');
      await seedEntry(target, 'VERIFIED', new Date('2026-04-01T10:00:00Z'));

      const profile = await db.findProfile(target, 51);

      expect(profile?.entries.map((entry) => entry.result)).toEqual([
        null,
        null,
        { finishTimeSeconds: 4_000, verified: false },
        { finishTimeSeconds: 4_000, verified: true },
      ]);
    });
  });

  describe('when the athlete has several entries', () => {
    beforeEach(async () => {
      await seedEntry(target, 'VERIFIED', new Date('2026-01-01T10:00:00Z'));
      await seedEntry(target, 'VERIFIED', new Date('2026-03-01T10:00:00Z'));
      await seedEntry(target, 'VERIFIED', new Date('2026-02-01T10:00:00Z'));
    });

    it('orders newest race first', async () => {
      const profile = await db.findProfile(target, 51);

      expect(profile?.entries.map((entry) => entry.date.toISOString())).toEqual([
        '2026-03-01T10:00:00.000Z',
        '2026-02-01T10:00:00.000Z',
        '2026-01-01T10:00:00.000Z',
      ]);
    });

    it('honours the limit', async () => {
      const profile = await db.findProfile(target, 2);

      expect(profile?.entries).toHaveLength(2);
    });
  });
});

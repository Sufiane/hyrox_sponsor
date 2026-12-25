import type { AthleteId } from '../common/ids';
import { STRIKE_REASON } from '../common/strike-reason';
import type { PrismaService } from '../prisma/prisma.service';
import { createAthlete, createAuction, createRaceEntry } from '../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../testing/throwaway-database';
import { TrustSignalsDb } from './trust-signals.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);

describe.skipIf(!reachable)('TrustSignalsDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: TrustSignalsDb;
  let target: AthleteId;
  let other: AthleteId;
  let dayOffset: number;

  async function seedEntry(
    athleteId: AthleteId,
    verificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED',
  ): Promise<string> {
    dayOffset += 1;

    const entry = await createRaceEntry(prisma, {
      athleteId,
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
        finishTimeSeconds: 4000,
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
    db = new TrustSignalsDb(prisma);
  });

  beforeEach(async () => {
    await prisma.strike.deleteMany();
    await prisma.raceResult.deleteMany();
    await prisma.auction.deleteMany();
    await prisma.raceEntry.deleteMany();
    await prisma.race.deleteMany();
    await prisma.athlete.deleteMany();

    target = (await createAthlete(prisma)).id as AthleteId;
    other = (await createAthlete(prisma)).id as AthleteId;
    dayOffset = 0;
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when the athlete id is unknown', () => {
    it('returns null', async () => {
      await expect(db.loadSignals('missing' as AthleteId)).resolves.toBeNull();
    });
  });

  describe('when the athlete has no records', () => {
    it('returns zero counts and not banned', async () => {
      await expect(db.loadSignals(target)).resolves.toEqual({
        isBanned: false,
        verifiedEntries: 0,
        verifiedResults: 0,
        completedSponsorships: 0,
        activeStrikes: 0,
      });
    });
  });

  describe('when the athlete is banned', () => {
    it('reflects isBanned', async () => {
      await prisma.athlete.update({ where: { id: target }, data: { isBanned: true } });

      await expect(db.loadSignals(target)).resolves.toMatchObject({ isBanned: true });
    });
  });

  describe('when entries exist in several statuses', () => {
    it('counts only the target verified entries', async () => {
      await seedEntry(target, 'VERIFIED');
      await seedEntry(target, 'VERIFIED');
      await seedEntry(target, 'PENDING');
      await seedEntry(target, 'REJECTED');
      await seedEntry(other, 'VERIFIED');

      await expect(db.loadSignals(target)).resolves.toMatchObject({ verifiedEntries: 2 });
    });
  });

  describe('when results exist in several statuses', () => {
    it('counts only the target verified results', async () => {
      await seedResult(await seedEntry(target, 'VERIFIED'), 'VERIFIED');
      await seedResult(await seedEntry(target, 'VERIFIED'), 'PENDING');
      await seedResult(await seedEntry(target, 'VERIFIED'), 'REJECTED');
      await seedResult(await seedEntry(other, 'VERIFIED'), 'VERIFIED');

      await expect(db.loadSignals(target)).resolves.toMatchObject({ verifiedResults: 1 });
    });
  });

  describe('when auctions exist in several outcomes', () => {
    it('counts only the target completed auctions', async () => {
      const entry = await seedEntry(target, 'VERIFIED');
      const otherEntry = await seedEntry(other, 'VERIFIED');

      await createAuction(prisma, { raceEntryId: entry, zone: 'LEFT_PEC', outcome: 'COMPLETED' });
      await createAuction(prisma, { raceEntryId: entry, zone: 'RIGHT_PEC', outcome: 'COMPLETED' });
      await createAuction(prisma, { raceEntryId: entry, zone: 'RIGHT_ARM', outcome: 'REFUNDED' });
      await createAuction(prisma, { raceEntryId: entry, zone: 'UPPER_BACK', outcome: 'PENDING' });
      await createAuction(prisma, { raceEntryId: otherEntry, zone: 'LEFT_PEC', outcome: 'COMPLETED' });

      await expect(db.loadSignals(target)).resolves.toMatchObject({ completedSponsorships: 2 });
    });
  });

  describe('when strikes exist', () => {
    it('counts only the target strikes not excluded from the count', async () => {
      const reason = STRIKE_REASON.PROOF_MISSED_DEADLINE;

      await prisma.strike.createMany({
        data: [
          { athleteId: target, reason },
          { athleteId: target, reason, excludedFromCount: false },
          { athleteId: target, reason, excludedFromCount: true },
          { athleteId: other, reason },
        ],
      });

      await expect(db.loadSignals(target)).resolves.toMatchObject({ activeStrikes: 2 });
    });
  });
  describe('loadSignalsBatch', () => {
    describe('when athletes have a mix of signals', () => {
      it('equals loadSignals for every athlete', async () => {
        const banned = (await createAthlete(prisma, { isBanned: true })).id as AthleteId;
        const reason = STRIKE_REASON.PROOF_MISSED_DEADLINE;
        const verified = await seedEntry(target, 'VERIFIED');
        const pending = await seedEntry(target, 'PENDING');
        const rejected = await seedEntry(target, 'REJECTED');
        const bannedEntry = await seedEntry(banned, 'VERIFIED');
        const otherEntry = await seedEntry(other, 'VERIFIED');

        await seedResult(verified, 'VERIFIED');
        await seedResult(pending, 'PENDING');
        await seedResult(rejected, 'REJECTED');
        await seedResult(otherEntry, 'VERIFIED');
        await createAuction(prisma, { raceEntryId: verified, zone: 'LEFT_PEC', outcome: 'COMPLETED' });
        await createAuction(prisma, { raceEntryId: pending, zone: 'RIGHT_PEC', outcome: 'COMPLETED' });
        await createAuction(prisma, { raceEntryId: verified, zone: 'RIGHT_ARM', outcome: 'REFUNDED' });
        await createAuction(prisma, { raceEntryId: bannedEntry, zone: 'LEFT_PEC', outcome: 'COMPLETED' });
        await prisma.strike.createMany({
          data: [
            { athleteId: target, reason },
            { athleteId: target, reason, excludedFromCount: true },
            { athleteId: banned, reason, excludedFromCount: false },
          ],
        });

        const ids = [target, other, banned];
        const batch = await db.loadSignalsBatch(ids);

        for (const id of ids) {
          expect(batch.get(id)).toEqual(await db.loadSignals(id));
        }
      });
    });

    describe('when an id is unknown', () => {
      it('leaves it out of the map', async () => {
        const batch = await db.loadSignalsBatch([target, 'missing' as AthleteId]);

        expect([...batch.keys()]).toEqual([target]);
      });
    });
  });
});

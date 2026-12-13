import type { AthleteId, AuctionId } from '../common/ids';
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
import { recordStrike, type RecordStrikeResult } from './strike-recorder.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);

describe.skipIf(!reachable)('recordStrike (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let athleteId: AthleteId;
  let raceDayOffset: number;

  async function createStruckAuction(): Promise<AuctionId> {
    raceDayOffset += 1;

    const raceLocalDate = new Date(Date.UTC(2026, 10, raceDayOffset));
    const raceEntry = await createRaceEntry(prisma, { athleteId, raceLocalDate });
    const auction = await createAuction(prisma, { raceEntryId: raceEntry.id });

    return auction.id as AuctionId;
  }

  function strikeInTransaction(auctionId: AuctionId): Promise<RecordStrikeResult> {
    return prisma.$transaction((tx) =>
      recordStrike(tx, { athleteId, auctionId, reason: STRIKE_REASON.PROOF_MISSED_DEADLINE }),
    );
  }

  async function strikeHoldingCommit(
    auctionId: AuctionId,
    recorded: () => void,
    release: Promise<void>,
  ): Promise<RecordStrikeResult> {
    return prisma.$transaction(async (tx) => {
      const result = await recordStrike(tx, { athleteId, auctionId, reason: STRIKE_REASON.PROOF_MISSED_DEADLINE });

      recorded();
      await release;

      return result;
    });
  }

  async function seedPriorStrikes(count: number): Promise<void> {
    await prisma.strike.createMany({
      data: Array.from({ length: count }, () => ({ athleteId, reason: STRIKE_REASON.PROOF_MISSED_DEADLINE })),
    });
    await prisma.athlete.update({ where: { id: athleteId }, data: { strikeCount: count } });
  }

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
  });

  beforeEach(async () => {
    await prisma.strike.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.auction.deleteMany();
    await prisma.raceEntry.deleteMany();
    await prisma.race.deleteMany();
    await prisma.athlete.deleteMany();

    const athlete = await createAthlete(prisma);

    athleteId = athlete.id as AthleteId;
    raceDayOffset = 0;
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when two strikes for one athlete commit concurrently at two existing strikes', () => {
    it('bans the athlete exactly once', async () => {
      await seedPriorStrikes(2);
      await prisma.refreshToken.create({
        data: { athleteId, tokenHash: 'hash-1', expiresAt: new Date(Date.now() + 86_400_000) },
      });
      const first = await createStruckAuction();
      const second = await createStruckAuction();

      let signalRecorded: () => void = () => undefined;
      let releaseCommit: () => void = () => undefined;
      const firstRecorded = new Promise<void>((resolve) => {
        signalRecorded = resolve;
      });
      const release = new Promise<void>((resolve) => {
        releaseCommit = resolve;
      });
      const holder = strikeHoldingCommit(first, signalRecorded, release);

      await firstRecorded;

      const competitor = strikeInTransaction(second);

      await new Promise((resolve) => setTimeout(resolve, 500));
      releaseCommit();

      const results = await Promise.all([holder, competitor]);
      const athlete = await prisma.athlete.findUniqueOrThrow({ where: { id: athleteId } });

      expect(results.filter((result) => result.newlyBanned)).toHaveLength(1);
      expect(athlete).toMatchObject({ isBanned: true, strikeCount: 4, banReason: 'strike_limit' });
      expect(athlete.bannedAt).not.toBeNull();
      expect(results.find((result) => result.newlyBanned)?.bannedAt).toEqual(athlete.bannedAt);
      await expect(prisma.refreshToken.count({ where: { athleteId, revokedAt: null } })).resolves.toBe(0);
    });
  });

  describe('when the same auction is struck twice', () => {
    it('records one strike and reports the replay', async () => {
      const auctionId = await createStruckAuction();

      const first = await strikeInTransaction(auctionId);
      const second = await strikeInTransaction(auctionId);

      expect(first.recorded).toBe(true);
      expect(second).toEqual({ recorded: false, activeCount: 1, newlyBanned: false, bannedAt: null });
      await expect(prisma.strike.count({ where: { athleteId } })).resolves.toBe(1);
      await expect(prisma.athlete.findUniqueOrThrow({ where: { id: athleteId } })).resolves.toMatchObject({
        strikeCount: 1,
      });
    });
  });

  describe('when the strike does not reach the threshold', () => {
    it('rolls up the count and leaves the athlete unbanned', async () => {
      const auctionId = await createStruckAuction();

      await strikeInTransaction(auctionId);

      await expect(prisma.athlete.findUniqueOrThrow({ where: { id: athleteId } })).resolves.toMatchObject({
        isBanned: false,
        strikeCount: 1,
        bannedAt: null,
        banReason: null,
      });
    });
  });

  describe('when a strike has no triggering auction', () => {
    it('allows several through the unique index', async () => {
      await prisma.strike.createMany({
        data: [
          { athleteId, reason: STRIKE_REASON.DISPUTE_REFUNDED },
          { athleteId, reason: STRIKE_REASON.DISPUTE_REFUNDED },
        ],
      });

      await expect(prisma.strike.count({ where: { athleteId } })).resolves.toBe(2);
    });
  });

  describe('when a second strike row is inserted directly for one auction', () => {
    it('rejects it through the unique index', async () => {
      const auctionId = await createStruckAuction();

      await prisma.strike.create({
        data: { athleteId, reason: STRIKE_REASON.DISPUTE_REFUNDED, triggeringAuctionId: auctionId },
      });

      await expect(
        prisma.strike.create({
          data: { athleteId, reason: STRIKE_REASON.PROOF_MISSED_DEADLINE, triggeringAuctionId: auctionId },
        }),
      ).rejects.toMatchObject({ code: 'P2002' });
    });
  });
});

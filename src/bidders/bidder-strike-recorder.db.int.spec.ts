import { BIDDER_STRIKE_REASON } from '../common/bidder-strike-reason';
import type { AuctionId, BidderId } from '../common/ids';
import type { PrismaService } from '../prisma/prisma.service';
import { createAthlete, createAuction, createBidder, createRaceEntry } from '../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../testing/throwaway-database';
import { recordBidderStrike, type RecordBidderStrikeResult } from './bidder-strike-recorder.db';
import type { BanPolicy } from './bidder-strike.policy';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const POLICY: BanPolicy = { tempBanThreshold: 3, permanentBanThreshold: 5, tempBanDays: 14, expiryDays: 180 };
const DAY_MS = 86_400_000;

describe.skipIf(!reachable)('recordBidderStrike (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let bidderId: BidderId;
  let athleteId: string;
  let raceDayOffset: number;

  async function createStruckAuction(): Promise<AuctionId> {
    raceDayOffset += 1;

    const raceLocalDate = new Date(Date.UTC(2026, 10, raceDayOffset));
    const raceEntry = await createRaceEntry(prisma, { athleteId, raceLocalDate });
    const auction = await createAuction(prisma, { raceEntryId: raceEntry.id });

    return auction.id as AuctionId;
  }

  function strikeInTransaction(auctionId: AuctionId): Promise<RecordBidderStrikeResult> {
    return prisma.$transaction((tx) =>
      recordBidderStrike(tx, { bidderId, auctionId, reason: BIDDER_STRIKE_REASON.PAYMENT_FAILED }, POLICY),
    );
  }

  function strikeHoldingCommit(
    auctionId: AuctionId,
    recorded: () => void,
    release: Promise<void>,
  ): Promise<RecordBidderStrikeResult> {
    return prisma.$transaction(async (tx) => {
      const result = await recordBidderStrike(
        tx,
        { bidderId, auctionId, reason: BIDDER_STRIKE_REASON.PAYMENT_FAILED },
        POLICY,
      );

      recorded();
      await release;

      return result;
    });
  }

  async function seedPriorStrikes(count: number, createdAt: Date = new Date()): Promise<void> {
    await prisma.bidderStrike.createMany({
      data: Array.from({ length: count }, () => ({ bidderId, reason: BIDDER_STRIKE_REASON.PAYMENT_FAILED, createdAt })),
    });
  }

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
  });

  beforeEach(async () => {
    await prisma.bidderStrike.deleteMany();
    await prisma.auction.deleteMany();
    await prisma.raceEntry.deleteMany();
    await prisma.race.deleteMany();
    await prisma.bidder.deleteMany();
    await prisma.athlete.deleteMany();

    const athlete = await createAthlete(prisma);
    const bidder = await createBidder(prisma);

    athleteId = athlete.id;
    bidderId = bidder.id as BidderId;
    raceDayOffset = 0;
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when two strikes for one bidder commit concurrently at two existing strikes', () => {
    it('sets one temporary ban', async () => {
      await seedPriorStrikes(2);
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
      const bidder = await prisma.bidder.findUniqueOrThrow({ where: { id: bidderId } });

      expect(results.filter((result) => result.ban === 'temporary')).toHaveLength(1);
      expect(bidder).toMatchObject({ banReason: 'strike_limit' });
      expect(bidder.bannedAt).not.toBeNull();
      expect(bidder.banExpiresAt).not.toBeNull();
    });
  });

  describe('when the same auction is struck twice', () => {
    it('records one strike and reports the replay', async () => {
      const auctionId = await createStruckAuction();

      const first = await strikeInTransaction(auctionId);
      const second = await strikeInTransaction(auctionId);

      expect(first.recorded).toBe(true);
      expect(second).toEqual({ recorded: false, activeCount: 1, ban: 'none' });
      await expect(prisma.bidderStrike.count({ where: { bidderId } })).resolves.toBe(1);
    });
  });

  describe('when prior strikes are older than the expiry window', () => {
    it('does not count them toward a ban', async () => {
      await seedPriorStrikes(2, new Date(Date.now() - (POLICY.expiryDays + 1) * DAY_MS));
      const auctionId = await createStruckAuction();

      const result = await strikeInTransaction(auctionId);

      expect(result).toEqual({ recorded: true, activeCount: 1, ban: 'none' });
      await expect(prisma.bidder.findUniqueOrThrow({ where: { id: bidderId } })).resolves.toMatchObject({
        bannedAt: null,
      });
    });
  });
});

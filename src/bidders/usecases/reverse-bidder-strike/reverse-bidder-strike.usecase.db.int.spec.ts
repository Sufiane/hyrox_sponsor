import { BIDDER_STRIKE_REASON } from '../../../common/bidder-strike-reason';
import {
  bidderId as toBidderId,
  bidderStrikeId,
  staffId,
  type BidderId,
  type BidderStrikeId,
} from '../../../common/ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { createBidder } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { BAN_REASON_MANUAL, BAN_REASON_STRIKE_LIMIT, type BanPolicy } from '../../bidder-strike.policy';
import { ReverseBidderStrikeUsecaseDb, type ReverseBidderStrikeOutcome } from './reverse-bidder-strike.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const POLICY: BanPolicy = { tempBanThreshold: 3, permanentBanThreshold: 5, tempBanDays: 14, expiryDays: 180 };
const reviewer = staffId('staff-1');
const reversalTime = new Date();

describe.skipIf(!reachable)('ReverseBidderStrikeUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: ReverseBidderStrikeUsecaseDb;
  let bidderId: BidderId;

  async function seedStrikes(count: number): Promise<BidderStrikeId[]> {
    const ids: BidderStrikeId[] = [];

    for (let i = 0; i < count; i += 1) {
      const strike = await prisma.bidderStrike.create({
        data: { bidderId, reason: BIDDER_STRIKE_REASON.PAYMENT_FAILED },
      });

      ids.push(bidderStrikeId(strike.id));
    }

    return ids;
  }

  async function ban(reason: string): Promise<void> {
    await prisma.bidder.update({
      where: { id: bidderId },
      data: { bannedAt: new Date(reversalTime.getTime() - 60_000), banExpiresAt: null, banReason: reason },
    });
  }

  function reverse(id: BidderStrikeId): Promise<ReverseBidderStrikeOutcome> {
    return db.reverse({ strikeId: id, staffId: reviewer, at: reversalTime });
  }

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new ReverseBidderStrikeUsecaseDb(prisma, POLICY);
  });

  beforeEach(async () => {
    await prisma.bidderStrike.deleteMany();
    await prisma.bidder.deleteMany();

    bidderId = toBidderId((await createBidder(prisma)).id);
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when the strike does not exist', () => {
    it('reports not found', async () => {
      await expect(reverse(bidderStrikeId('missing'))).resolves.toEqual({ status: 'not_found' });
    });
  });

  describe('when the strike is active', () => {
    it('marks it reversed and records the staff id', async () => {
      const [first] = await seedStrikes(2);

      await expect(reverse(first)).resolves.toEqual({ status: 'reversed', activeCount: 1, unbanned: false });

      await expect(prisma.bidderStrike.findUniqueOrThrow({ where: { id: first } })).resolves.toMatchObject({
        reversedBy: 'staff-1',
        reversedAt: reversalTime,
      });
    });
  });

  describe('when the strike is already reversed', () => {
    it('reports already reversed', async () => {
      const [first] = await seedStrikes(2);

      await reverse(first);

      await expect(reverse(first)).resolves.toEqual({ status: 'already_reversed' });
    });
  });

  describe('when the bidder is banned for strike_limit', () => {
    describe('when the count drops below the threshold', () => {
      it('clears the ban columns', async () => {
        const [first] = await seedStrikes(3);
        await ban(BAN_REASON_STRIKE_LIMIT);

        await expect(reverse(first)).resolves.toEqual({ status: 'reversed', activeCount: 2, unbanned: true });

        await expect(prisma.bidder.findUniqueOrThrow({ where: { id: bidderId } })).resolves.toMatchObject({
          bannedAt: null,
          banExpiresAt: null,
          banReason: null,
        });
      });
    });

    describe('when the count stays at or above the threshold', () => {
      it('keeps the ban', async () => {
        const [first] = await seedStrikes(4);
        await ban(BAN_REASON_STRIKE_LIMIT);

        await expect(reverse(first)).resolves.toEqual({ status: 'reversed', activeCount: 3, unbanned: false });

        await expect(prisma.bidder.findUniqueOrThrow({ where: { id: bidderId } })).resolves.toMatchObject({
          banReason: BAN_REASON_STRIKE_LIMIT,
        });
      });
    });
  });

  describe('when the reversed strike already expired', () => {
    it('keeps the strike-limit ban', async () => {
      const expired = await prisma.bidderStrike.create({
        data: {
          bidderId,
          reason: BIDDER_STRIKE_REASON.PAYMENT_FAILED,
          createdAt: new Date(reversalTime.getTime() - 181 * 86_400_000),
        },
      });
      await seedStrikes(2);
      await ban(BAN_REASON_STRIKE_LIMIT);

      await expect(reverse(bidderStrikeId(expired.id))).resolves.toEqual({
        status: 'reversed',
        activeCount: 2,
        unbanned: false,
      });

      await expect(prisma.bidder.findUniqueOrThrow({ where: { id: bidderId } })).resolves.toMatchObject({
        banReason: BAN_REASON_STRIKE_LIMIT,
      });
    });
  });

  describe('when the bidder is banned manually', () => {
    it('keeps the ban even below the threshold', async () => {
      const [first] = await seedStrikes(3);
      await ban(BAN_REASON_MANUAL);

      await expect(reverse(first)).resolves.toEqual({ status: 'reversed', activeCount: 2, unbanned: false });

      await expect(prisma.bidder.findUniqueOrThrow({ where: { id: bidderId } })).resolves.toMatchObject({
        banReason: BAN_REASON_MANUAL,
      });
    });
  });
});

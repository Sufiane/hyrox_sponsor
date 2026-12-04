import { UNIQUE_VIOLATION } from '../../../common/prisma-error-codes';
import type { PrismaService } from '../../../prisma/prisma.service';
import { createAuction, createBidder } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);

describe.skipIf(!reachable)('single won bid per auction (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let firstBidId: string;
  let secondBidId: string;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
  });

  beforeEach(async () => {
    const auction = await createAuction(prisma);
    const first = await createBidder(prisma);
    const second = await createBidder(prisma);
    const firstBid = await prisma.bid.create({
      data: { auctionId: auction.id, bidderId: first.id, amountCents: 5_000, status: 'OUTBID' },
    });
    const secondBid = await prisma.bid.create({
      data: { auctionId: auction.id, bidderId: second.id, amountCents: 6_000, status: 'OUTBID' },
    });

    firstBidId = firstBid.id;
    secondBidId = secondBid.id;
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when a second bid on the auction is set WON', () => {
    beforeEach(async () => {
      await prisma.bid.update({ where: { id: firstBidId }, data: { status: 'WON' } });
    });

    it('rejects with a unique violation', async () => {
      const attempt = prisma.bid.update({ where: { id: secondBidId }, data: { status: 'WON' } });

      await expect(attempt).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
    });
  });

  describe('when the first WON bid is set PAYMENT_FAILED', () => {
    beforeEach(async () => {
      await prisma.bid.update({ where: { id: firstBidId }, data: { status: 'WON' } });
      await prisma.bid.update({ where: { id: firstBidId }, data: { status: 'PAYMENT_FAILED' } });
    });

    it('allows a second bid to be set WON', async () => {
      const won = await prisma.bid.update({ where: { id: secondBidId }, data: { status: 'WON' } });

      expect(won.status).toBe('WON');
    });
  });

  describe('when a bid is created with a fallback consent version', () => {
    it('persists the version', async () => {
      const auction = await createAuction(prisma);
      const bidder = await createBidder(prisma);

      const bid = await prisma.bid.create({
        data: {
          auctionId: auction.id,
          bidderId: bidder.id,
          amountCents: 5_000,
          fallbackConsentVersion: '2026-12-03-draft',
        },
      });

      expect(bid.fallbackConsentVersion).toBe('2026-12-03-draft');
    });
  });

  describe('when a bid is created without a fallback consent version', () => {
    it('defaults the version to null', async () => {
      const bid = await prisma.bid.findUniqueOrThrow({ where: { id: firstBidId } });

      expect(bid.fallbackConsentVersion).toBeNull();
    });
  });
});

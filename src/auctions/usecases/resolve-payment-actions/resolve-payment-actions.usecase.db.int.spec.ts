import type { AuctionId } from '../../../common/ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { createAuction, createBidder } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { ResolvePaymentActionsUsecaseDb } from './resolve-payment-actions.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const ONE_DAY_MILLIS = 86_400_000;

describe.skipIf(!reachable)('ResolvePaymentActionsUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: ResolvePaymentActionsUsecaseDb;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new ResolvePaymentActionsUsecaseDb(prisma);
  });

  beforeEach(async () => {
    await prisma.auction.updateMany({
      where: { outcome: 'PAYMENT_ACTION_REQUIRED' },
      data: { outcome: 'AWAITING_PROOF', paymentActionDeadlineAt: null, paymentActionIntentId: null },
    });
  });

  afterAll(async () => {
    await database?.drop();
  });

  async function seedAuction(
    outcome: 'PAYMENT_ACTION_REQUIRED' | 'PAYMENT_PENDING',
    bidStatuses: Array<'WON' | 'LOST'>,
  ): Promise<AuctionId> {
    const auction = await createAuction(prisma, {
      status: 'CLOSED',
      outcome,
      closeAt: new Date(Date.now() - 60_000),
      ...(outcome === 'PAYMENT_ACTION_REQUIRED'
        ? {
            paymentActionDeadlineAt: new Date(Date.now() + ONE_DAY_MILLIS),
            paymentActionIntentId: `pi_${Math.random().toString(36).slice(2)}`,
          }
        : {}),
    });

    for (const [index, status] of bidStatuses.entries()) {
      const bidder = await createBidder(prisma);

      await prisma.bid.create({
        data: { auctionId: auction.id, bidderId: bidder.id, amountCents: 5_000 - index * 100, status },
      });
    }

    return auction.id as AuctionId;
  }

  describe('findAwaiting', () => {
    describe('when auctions have other outcomes', () => {
      it('returns only those waiting for a payment action', async () => {
        const waiting = await seedAuction('PAYMENT_ACTION_REQUIRED', ['WON']);
        await seedAuction('PAYMENT_PENDING', ['WON']);

        await expect(db.findAwaiting(null, 100)).resolves.toEqual([waiting]);
      });
    });

    describe('when there are more auctions than the page size', () => {
      it('pages by id', async () => {
        const created = [
          await seedAuction('PAYMENT_ACTION_REQUIRED', ['WON']),
          await seedAuction('PAYMENT_ACTION_REQUIRED', ['WON']),
          await seedAuction('PAYMENT_ACTION_REQUIRED', ['WON']),
        ].sort();

        const first = await db.findAwaiting(null, 2);
        const second = await db.findAwaiting(first[1], 2);

        expect([...first, ...second]).toEqual(created);
      });
    });
  });

  describe('loadAwaiting', () => {
    describe('when the auction waits with one won bid', () => {
      it('returns the waiting payment', async () => {
        const auctionId = await seedAuction('PAYMENT_ACTION_REQUIRED', ['WON', 'LOST']);

        const awaiting = await db.loadAwaiting(auctionId);

        expect(awaiting).toMatchObject({ auctionId, bid: { amountCents: 5_000 } });
        expect(awaiting?.paymentIntentId).toMatch(/^pi_/);
      });
    });

    describe('when the won bid is missing', () => {
      it('returns null', async () => {
        const auctionId = await seedAuction('PAYMENT_ACTION_REQUIRED', ['LOST']);

        await expect(db.loadAwaiting(auctionId)).resolves.toBeNull();
      });
    });

    describe('when the auction has another outcome', () => {
      it('returns null', async () => {
        const auctionId = await seedAuction('PAYMENT_PENDING', ['WON']);

        await expect(db.loadAwaiting(auctionId)).resolves.toBeNull();
      });
    });

    describe('when the deadline column is empty', () => {
      it('returns null', async () => {
        const auctionId = await seedAuction('PAYMENT_ACTION_REQUIRED', ['WON']);
        await prisma.auction.update({ where: { id: auctionId }, data: { paymentActionDeadlineAt: null } });

        await expect(db.loadAwaiting(auctionId)).resolves.toBeNull();
      });
    });
  });
});

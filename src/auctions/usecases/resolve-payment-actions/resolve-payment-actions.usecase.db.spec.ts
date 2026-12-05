import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { AuctionId } from '../../../common/ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { ResolvePaymentActionsUsecaseDb } from './resolve-payment-actions.usecase.db';

describe('ResolvePaymentActionsUsecaseDb', () => {
  const auctionId = 'auction-1' as AuctionId;
  const raceDate = new Date('2026-11-14T15:00:00Z');
  const deadlineAt = new Date('2026-11-10T06:00:00Z');
  let prisma: DeepMockProxy<PrismaService>;
  let db: ResolvePaymentActionsUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new ResolvePaymentActionsUsecaseDb(prisma);
  });

  describe('findAwaiting', () => {
    beforeEach(() => {
      prisma.auction.findMany.mockResolvedValue([{ id: 'auction-1' }] as never);
    });

    it('selects closed auctions waiting for a payment action, ordered by id', async () => {
      await db.findAwaiting(null, 100);

      expect(prisma.auction.findMany).toHaveBeenCalledWith({
        where: { status: 'CLOSED', outcome: 'PAYMENT_ACTION_REQUIRED' },
        select: { id: true },
        orderBy: { id: 'asc' },
        take: 100,
      });
    });

    it('starts after the cursor when given one', async () => {
      await db.findAwaiting('auction-0' as AuctionId, 100);

      expect(prisma.auction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ id: { gt: 'auction-0' } }) }),
      );
    });

    it('returns the auction ids', async () => {
      await expect(db.findAwaiting(null, 100)).resolves.toEqual(['auction-1']);
    });
  });

  describe('loadAwaiting', () => {
    function row(overrides: Record<string, unknown> = {}): never {
      return {
        raceEntry: { raceDate },
        paymentActionDeadlineAt: deadlineAt,
        paymentActionIntentId: 'pi_1',
        bids: [{ id: 'bid-1', bidderId: 'bidder-1', amountCents: 5_000 }],
        ...overrides,
      } as never;
    }

    describe('when the auction is waiting with one won bid', () => {
      beforeEach(() => {
        prisma.auction.findFirst.mockResolvedValue(row());
      });

      it('queries closed auctions waiting for a payment action', async () => {
        await db.loadAwaiting(auctionId);

        expect(prisma.auction.findFirst).toHaveBeenCalledWith(
          expect.objectContaining({
            where: {
              id: auctionId,
              status: 'CLOSED',
              outcome: 'PAYMENT_ACTION_REQUIRED',
              paymentActionDeadlineAt: { not: null },
              paymentActionIntentId: { not: null },
            },
          }),
        );
      });

      it('returns the branded awaiting payment', async () => {
        await expect(db.loadAwaiting(auctionId)).resolves.toEqual({
          auctionId,
          raceDate,
          deadlineAt,
          paymentIntentId: 'pi_1',
          bid: { bidId: 'bid-1', bidderId: 'bidder-1', amountCents: 5_000 },
        });
      });
    });

    describe('when no auction matches', () => {
      beforeEach(() => {
        prisma.auction.findFirst.mockResolvedValue(null);
      });

      it('returns null', async () => {
        await expect(db.loadAwaiting(auctionId)).resolves.toBeNull();
      });
    });

    describe('when there is no won bid', () => {
      beforeEach(() => {
        prisma.auction.findFirst.mockResolvedValue(row({ bids: [] }));
      });

      it('returns null', async () => {
        await expect(db.loadAwaiting(auctionId)).resolves.toBeNull();
      });
    });

    describe('when there are two won bids', () => {
      beforeEach(() => {
        prisma.auction.findFirst.mockResolvedValue(
          row({
            bids: [
              { id: 'bid-1', bidderId: 'bidder-1', amountCents: 5_000 },
              { id: 'bid-2', bidderId: 'bidder-2', amountCents: 4_000 },
            ],
          }),
        );
      });

      it('returns null', async () => {
        await expect(db.loadAwaiting(auctionId)).resolves.toBeNull();
      });
    });
  });
});

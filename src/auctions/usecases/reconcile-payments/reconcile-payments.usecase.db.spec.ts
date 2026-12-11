import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { auctionId, bidderId, bidId } from '../../../common/ids';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { ReconcilePaymentsUsecaseDb } from './reconcile-payments.usecase.db';

describe('ReconcilePaymentsUsecaseDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: ReconcilePaymentsUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new ReconcilePaymentsUsecaseDb(prisma);
  });

  describe('findByIntent', () => {
    describe('when no row carries the intent', () => {
      beforeEach(() => {
        prisma.escrowTransaction.findMany.mockResolvedValue([]);
      });

      it('looks the intent up by id and returns null', async () => {
        await expect(db.findByIntent(stripePaymentIntentId('pi_1'))).resolves.toBeNull();
        expect(prisma.escrowTransaction.findMany).toHaveBeenCalledWith(
          expect.objectContaining({ where: { stripePaymentIntentId: 'pi_1' } }),
        );
      });
    });

    describe('when rows exist', () => {
      beforeEach(() => {
        prisma.escrowTransaction.findMany.mockResolvedValue([
          { type: 'AUTHORIZED', amountCents: 5_000, bidId: 'bid-1' },
          { type: 'VOIDED', amountCents: 5_000, bidId: 'bid-1' },
        ] as never);
        prisma.bid.findUnique.mockResolvedValue({
          id: 'bid-1',
          status: 'OUTBID',
          auction: { outcome: 'PAYMENT_PENDING' },
          escrowTransactions: [{ stripePaymentIntentId: 'pi_charge' }],
        } as never);
      });

      it('reads the bid facts from the bid itself', async () => {
        await db.findByIntent(stripePaymentIntentId('pi_1'));

        expect(prisma.bid.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'bid-1' } }));
      });

      it('maps the ledger', async () => {
        await expect(db.findByIntent(stripePaymentIntentId('pi_1'))).resolves.toEqual({
          bidId: 'bid-1',
          bidStatus: 'OUTBID',
          auctionOutcome: 'PAYMENT_PENDING',
          capturedIntentId: 'pi_charge',
          types: ['AUTHORIZED', 'VOIDED'],
          authorizedCents: 5_000,
        });
      });
    });

    describe('when the bid is missing', () => {
      beforeEach(() => {
        prisma.escrowTransaction.findMany.mockResolvedValue([
          { type: 'AUTHORIZED', amountCents: 5_000, bidId: 'bid-1' },
        ] as never);
        prisma.bid.findUnique.mockResolvedValue(null);
      });

      it('returns null', async () => {
        await expect(db.findByIntent(stripePaymentIntentId('pi_1'))).resolves.toBeNull();
      });
    });

    describe('when the authorized row is not the oldest', () => {
      beforeEach(() => {
        prisma.escrowTransaction.findMany.mockResolvedValue([
          { type: 'CAPTURED', amountCents: 4_000, bidId: 'bid-1' },
          { type: 'AUTHORIZED', amountCents: 5_000, bidId: 'bid-1' },
        ] as never);
        prisma.bid.findUnique.mockResolvedValue({
          id: 'bid-1',
          status: 'OUTBID',
          auction: { outcome: 'PENDING' },
          escrowTransactions: [],
        } as never);
      });

      it('takes the amount from the authorized row', async () => {
        await expect(db.findByIntent(stripePaymentIntentId('pi_1'))).resolves.toMatchObject({
          authorizedCents: 5_000,
        });
      });
    });
  });

  describe('findBid', () => {
    describe('when the auction outcome is not a payment state', () => {
      beforeEach(() => {
        prisma.bid.findUnique.mockResolvedValue({
          id: 'bid-1',
          status: 'WON',
          auction: { outcome: 'PENDING' },
          escrowTransactions: [],
        } as never);
      });

      it('maps it to OTHER', async () => {
        await expect(db.findBid(bidId('bid-1'))).resolves.toMatchObject({ auctionOutcome: 'OTHER' });
      });
    });

    describe('when the bid has no captured row', () => {
      beforeEach(() => {
        prisma.bid.findUnique.mockResolvedValue({
          id: 'bid-1',
          status: 'LEADING',
          auction: { outcome: 'PENDING' },
          escrowTransactions: [],
        } as never);
      });

      it('finds it by id with no captured intent', async () => {
        await expect(db.findBid(bidId('bid-1'))).resolves.toEqual({
          bidId: 'bid-1',
          bidStatus: 'LEADING',
          auctionOutcome: 'OTHER',
          capturedIntentId: null,
        });
        expect(prisma.bid.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'bid-1' } }));
      });

      it('picks the earliest captured row deterministically', async () => {
        await db.findBid(bidId('bid-1'));

        expect(prisma.bid.findUnique).toHaveBeenCalledWith(
          expect.objectContaining({
            select: expect.objectContaining({
              escrowTransactions: expect.objectContaining({
                where: { type: 'CAPTURED' },
                orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                take: 1,
              }),
            }),
          }),
        );
      });
    });

    describe('when the bid does not exist', () => {
      beforeEach(() => {
        prisma.bid.findUnique.mockResolvedValue(null);
      });

      it('returns null', async () => {
        await expect(db.findBid(bidId('bid-1'))).resolves.toBeNull();
      });
    });
  });

  describe('originExists', () => {
    describe('when both exist', () => {
      beforeEach(() => {
        prisma.auction.count.mockResolvedValue(1);
        prisma.bidder.count.mockResolvedValue(1);
      });

      it('returns true after counting each by id', async () => {
        await expect(db.originExists(auctionId('auction-1'), bidderId('bidder-1'))).resolves.toBe(true);
        expect(prisma.auction.count).toHaveBeenCalledWith({ where: { id: 'auction-1' } });
        expect(prisma.bidder.count).toHaveBeenCalledWith({ where: { id: 'bidder-1' } });
      });
    });

    describe('when only the auction exists', () => {
      beforeEach(() => {
        prisma.auction.count.mockResolvedValue(1);
        prisma.bidder.count.mockResolvedValue(0);
      });

      it('returns false', async () => {
        await expect(db.originExists(auctionId('auction-1'), bidderId('bidder-1'))).resolves.toBe(false);
      });
    });

    describe('when only the bidder exists', () => {
      beforeEach(() => {
        prisma.auction.count.mockResolvedValue(0);
        prisma.bidder.count.mockResolvedValue(1);
      });

      it('returns false', async () => {
        await expect(db.originExists(auctionId('auction-1'), bidderId('bidder-1'))).resolves.toBe(false);
      });
    });
  });
});

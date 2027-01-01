import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { AuctionId, BidId, BidderId, DisputeId } from '../../../common/ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { RaiseDisputeUsecaseDb } from './raise-dispute.usecase.db';

const auctionId = 'auction-1' as AuctionId;
const bidderIdValue = 'bidder-1' as BidderId;

describe('RaiseDisputeUsecaseDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: RaiseDisputeUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new RaiseDisputeUsecaseDb(prisma);
  });

  describe('findBidder', () => {
    describe('when the bidder does not exist', () => {
      it('returns null', async () => {
        prisma.bidder.findUnique.mockResolvedValue(null);

        await expect(db.findBidder(bidderIdValue)).resolves.toBeNull();
      });
    });

    describe('when the bidder exists', () => {
      it('returns the branded bidder', async () => {
        prisma.bidder.findUnique.mockResolvedValue({
          id: bidderIdValue,
          email: 'Bidder@Example.com',
          tokenVersion: 2,
        } as never);

        await expect(db.findBidder(bidderIdValue)).resolves.toEqual({
          id: bidderIdValue,
          email: 'bidder@example.com',
          tokenVersion: 2,
        });
      });
    });
  });

  describe('findRaiseContext', () => {
    describe('when the auction does not exist', () => {
      it('returns null', async () => {
        prisma.auction.findUnique.mockResolvedValue(null);

        await expect(db.findRaiseContext(auctionId)).resolves.toBeNull();
      });
    });

    describe('when the auction has a won bid with a captured row', () => {
      it('returns the branded context', async () => {
        prisma.auction.findUnique.mockResolvedValue({
          outcome: 'AWAITING_PROOF',
          bids: [
            {
              id: 'bid-1',
              bidderId: bidderIdValue,
              amountCents: 15_000,
              escrowTransactions: [{ stripePaymentIntentId: 'pi_123', amountCents: 15_000 }],
            },
          ],
          disputes: [],
        } as never);

        await expect(db.findRaiseContext(auctionId)).resolves.toEqual({
          outcome: 'AWAITING_PROOF',
          wonBid: { bidId: 'bid-1' as BidId, bidderId: bidderIdValue, amountCents: 15_000 },
          captured: { paymentIntentId: 'pi_123', amountCents: 15_000 },
          openDispute: null,
        });
      });
    });

    describe('when the auction has an open dispute', () => {
      it('returns the branded dispute', async () => {
        prisma.auction.findUnique.mockResolvedValue({
          outcome: 'DISPUTED',
          bids: [],
          disputes: [{ id: 'dispute-1', status: 'ARBITRATION' }],
        } as never);

        await expect(db.findRaiseContext(auctionId)).resolves.toEqual({
          outcome: 'DISPUTED',
          wonBid: null,
          captured: null,
          openDispute: { id: 'dispute-1' as DisputeId, status: 'ARBITRATION' },
        });
      });
    });
  });

  describe('findNotifyContext', () => {
    describe('when the auction does not exist', () => {
      it('returns null', async () => {
        prisma.auction.findUnique.mockResolvedValue(null);

        await expect(db.findNotifyContext(auctionId)).resolves.toBeNull();
      });
    });

    describe('when the auction exists', () => {
      it('returns the normalized athlete and race details', async () => {
        prisma.auction.findUnique.mockResolvedValue({
          zone: 'LEFT_PEC',
          raceEntry: { race: { name: 'Hyrox London' }, athlete: { name: 'Alex Runner', email: 'Alex@Example.com' } },
        } as never);

        await expect(db.findNotifyContext(auctionId)).resolves.toEqual({
          zone: 'LEFT_PEC',
          raceName: 'Hyrox London',
          athleteName: 'Alex Runner',
          athleteEmail: 'alex@example.com',
        });
      });
    });
  });

  describe('raise', () => {
    const input = { auctionId, bidderId: bidderIdValue, reason: 'no sponsorship' };

    beforeEach(() => {
      prisma.$transaction.mockImplementation((callback: unknown) =>
        (callback as (tx: unknown) => Promise<unknown>)(prisma),
      );
    });

    describe('when both writes match', () => {
      beforeEach(() => {
        prisma.auction.updateMany.mockResolvedValue({ count: 1 });
        prisma.dispute.create.mockResolvedValue({ id: 'dispute-9' } as never);
      });

      it('returns the created dispute id', async () => {
        await expect(db.raise(input)).resolves.toEqual({ created: true, disputeId: 'dispute-9' });
      });

      it('flips the auction to DISPUTED', async () => {
        await db.raise(input);

        expect(prisma.auction.updateMany).toHaveBeenCalledWith({
          where: { id: auctionId, outcome: { in: ['AWAITING_PROOF', 'PROOF_APPROVED'] } },
          data: { outcome: 'DISPUTED' },
        });
      });

      it('creates the dispute as OPEN', async () => {
        await db.raise(input);

        expect(prisma.dispute.create).toHaveBeenCalledWith({
          data: { auctionId, raisedBy: bidderIdValue, reason: 'no sponsorship', status: 'OPEN' },
          select: { id: true },
        });
      });
    });

    describe('when the auction update matches nothing', () => {
      beforeEach(() => {
        prisma.auction.updateMany.mockResolvedValue({ count: 0 });
      });

      it('returns not created without creating a dispute', async () => {
        await expect(db.raise(input)).resolves.toEqual({ created: false });
        expect(prisma.dispute.create).not.toHaveBeenCalled();
      });
    });

    describe('when the transaction fails', () => {
      it('rethrows the error', async () => {
        prisma.$transaction.mockRejectedValue(new Error('db down'));

        await expect(db.raise(input)).rejects.toThrow('db down');
      });
    });
  });
});

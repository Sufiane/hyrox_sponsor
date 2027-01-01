import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { recordBidderStrike } from '../../../bidders/bidder-strike-recorder.db';
import type { BidderStrikeConfig } from '../../../bidders/bidder-strike.config';
import { BIDDER_STRIKE_REASON } from '../../../common/bidder-strike-reason';
import { athleteId, bidderId, type AuctionId, type BidId, type DisputeId } from '../../../common/ids';
import { cents, type Cents } from '../../../common/money';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { recordStrike } from '../../../trust/strike-recorder.db';
import { ResolveDisputeUsecaseDb } from './resolve-dispute.usecase.db';

vi.mock('../../../trust/strike-recorder.db', () => ({ recordStrike: vi.fn() }));
vi.mock('../../../bidders/bidder-strike-recorder.db', () => ({ recordBidderStrike: vi.fn() }));

const athleteIdValue = athleteId('athlete-1');
const raisedByValue = bidderId('bidder-1');
const strikePolicy: BidderStrikeConfig = {
  tempBanThreshold: 3,
  permanentBanThreshold: 5,
  tempBanDays: 14,
  expiryDays: 180,
};
const disputeIdValue = 'dispute-1' as DisputeId;
const auctionIdValue = 'auction-1' as AuctionId;
const bidIdValue = 'bid-1' as BidId;
const capturedAmount: Cents = cents(15_000);
const at = new Date('2026-12-06T12:00:00.000Z');

describe('ResolveDisputeUsecaseDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: ResolveDisputeUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new ResolveDisputeUsecaseDb(prisma, strikePolicy);
  });

  describe('findResolveContext', () => {
    describe('when the dispute does not exist', () => {
      it('returns null', async () => {
        prisma.dispute.findUnique.mockResolvedValue(null);

        await expect(db.findResolveContext(disputeIdValue)).resolves.toBeNull();
      });
    });

    describe('when the dispute has a won bid with a captured row and an approved proof', () => {
      it('returns the branded context', async () => {
        prisma.dispute.findUnique.mockResolvedValue({
          id: disputeIdValue,
          raisedBy: raisedByValue,
          status: 'OPEN',
          auctionId: auctionIdValue,
          auction: {
            outcome: 'DISPUTED',
            zone: 'LEFT_PEC',
            raceEntry: {
              athleteId: athleteIdValue,
              athlete: { name: 'Alex Runner', email: 'Alex@Example.com' },
              race: { name: 'Hyrox London' },
            },
            stripeTransferId: null,
            bids: [
              {
                id: bidIdValue,
                amountCents: 15_000,
                bidder: { email: 'Bidder@Example.com' },
                escrowTransactions: [{ stripePaymentIntentId: 'pi_123', amountCents: 15_000, type: 'CAPTURED' }],
              },
            ],
            sponsorshipProof: { reviewStatus: 'APPROVED' },
          },
        } as never);

        await expect(db.findResolveContext(disputeIdValue)).resolves.toEqual({
          disputeId: disputeIdValue,
          status: 'OPEN',
          auctionId: auctionIdValue,
          athleteId: athleteIdValue,
          raisedBy: raisedByValue,
          athleteName: 'Alex Runner',
          athleteEmail: 'Alex@Example.com',
          zone: 'LEFT_PEC',
          raceName: 'Hyrox London',
          bidderEmail: 'Bidder@Example.com',
          outcome: 'DISPUTED',
          transferId: null,
          wonBid: { bidId: bidIdValue, amountCents: 15_000 },
          captured: { paymentIntentId: stripePaymentIntentId('pi_123'), amountCents: 15_000 },
          hasRefunded: false,
          proofStatus: 'APPROVED',
        });
      });
    });

    describe('when a refunded ledger row exists for the won bid', () => {
      it('reports hasRefunded', async () => {
        prisma.dispute.findUnique.mockResolvedValue({
          id: disputeIdValue,
          raisedBy: raisedByValue,
          status: 'OPEN',
          auctionId: auctionIdValue,
          auction: {
            outcome: 'DISPUTED',
            zone: 'LEFT_PEC',
            raceEntry: {
              athleteId: athleteIdValue,
              athlete: { name: 'Alex Runner', email: 'Alex@Example.com' },
              race: { name: 'Hyrox London' },
            },
            stripeTransferId: null,
            bids: [
              {
                id: bidIdValue,
                amountCents: 15_000,
                bidder: { email: 'Bidder@Example.com' },
                escrowTransactions: [
                  { stripePaymentIntentId: 'pi_123', amountCents: 15_000, type: 'CAPTURED' },
                  { stripePaymentIntentId: 'pi_123', amountCents: 15_000, type: 'REFUNDED' },
                ],
              },
            ],
            sponsorshipProof: null,
          },
        } as never);

        const found = await db.findResolveContext(disputeIdValue);

        expect(found?.hasRefunded).toBe(true);
        expect(found?.captured).toEqual({
          paymentIntentId: stripePaymentIntentId('pi_123'),
          amountCents: 15_000,
        });
      });
    });

    describe('when the auction carries a stripe transfer', () => {
      it('returns the branded transfer id', async () => {
        prisma.dispute.findUnique.mockResolvedValue({
          id: disputeIdValue,
          raisedBy: raisedByValue,
          status: 'OPEN',
          auctionId: auctionIdValue,
          auction: {
            outcome: 'DISPUTED',
            zone: 'LEFT_PEC',
            raceEntry: {
              athleteId: athleteIdValue,
              athlete: { name: 'Alex Runner', email: 'Alex@Example.com' },
              race: { name: 'Hyrox London' },
            },
            stripeTransferId: 'tr_123',
            bids: [],
            sponsorshipProof: null,
          },
        } as never);

        const found = await db.findResolveContext(disputeIdValue);

        expect(found?.transferId).toBe('tr_123');
        expect(found?.wonBid).toBeNull();
        expect(found?.captured).toBeNull();
        expect(found?.proofStatus).toBeNull();
      });
    });
  });

  describe('refund', () => {
    const input = {
      disputeId: disputeIdValue,
      auctionId: auctionIdValue,
      athleteId: athleteIdValue,
      bidId: bidIdValue,
      paymentIntentId: stripePaymentIntentId('pi_123'),
      amountCents: capturedAmount,
      resolutionNotes: 'refunded',
      at,
    };

    beforeEach(() => {
      prisma.$transaction.mockImplementation((callback: unknown) =>
        (callback as (tx: unknown) => Promise<unknown>)(prisma),
      );
      vi.mocked(recordStrike).mockReset();
      vi.mocked(recordStrike).mockResolvedValue({ recorded: true, activeCount: 1, newlyBanned: false, bannedAt: null });
    });

    describe('when all three writes match', () => {
      beforeEach(() => {
        prisma.dispute.updateMany.mockResolvedValue({ count: 1 });
        prisma.escrowTransaction.createMany.mockResolvedValue({ count: 1 });
        prisma.auction.updateMany.mockResolvedValue({ count: 1 });
      });

      it('returns resolved without a new ban', async () => {
        await expect(db.refund(input)).resolves.toEqual({ resolved: true, ban: null });
      });

      it('records the dispute_refunded strike through the recorder in the same transaction', async () => {
        await db.refund(input);

        expect(recordStrike).toHaveBeenCalledWith(prisma, {
          athleteId: athleteIdValue,
          auctionId: auctionIdValue,
          reason: 'dispute_refunded',
        });
        expect(recordBidderStrike).not.toHaveBeenCalled();
      });

      it('records the strike after the auction flip', async () => {
        await db.refund(input);

        expect(prisma.auction.updateMany.mock.invocationCallOrder[0]).toBeLessThan(
          vi.mocked(recordStrike).mock.invocationCallOrder[0],
        );
      });

      describe('when the strike bans the athlete', () => {
        beforeEach(() => {
          vi.mocked(recordStrike).mockResolvedValue({
            recorded: true,
            activeCount: 3,
            newlyBanned: true,
            bannedAt: new Date('2026-12-13T10:00:00Z'),
          });
        });

        it('returns resolved with the new ban', async () => {
          await expect(db.refund(input)).resolves.toEqual({
            resolved: true,
            ban: { bannedAt: new Date('2026-12-13T10:00:00Z'), activeCount: 3 },
          });
        });
      });

      describe('when the recorder throws', () => {
        beforeEach(() => {
          vi.mocked(recordStrike).mockRejectedValue(new Error('athlete_not_found'));
        });

        it('rejects so the transaction rolls back', async () => {
          await expect(db.refund(input)).rejects.toThrow('athlete_not_found');
        });
      });

      it('resolves the dispute with the notes and timestamp', async () => {
        await db.refund(input);

        expect(prisma.dispute.updateMany).toHaveBeenCalledWith({
          where: { id: disputeIdValue, status: { in: ['OPEN', 'ARBITRATION'] } },
          data: { status: 'RESOLVED_REFUND', resolutionNotes: 'refunded', resolvedAt: at },
        });
      });

      it('creates exactly one refunded ledger row for the won bid on the same payment intent', async () => {
        await db.refund(input);

        expect(prisma.escrowTransaction.createMany).toHaveBeenCalledWith({
          data: [{ bidId: bidIdValue, stripePaymentIntentId: 'pi_123', type: 'REFUNDED', amountCents: 15_000 }],
          skipDuplicates: true,
        });
      });

      it('flips the auction to REFUNDED', async () => {
        await db.refund(input);

        expect(prisma.auction.updateMany).toHaveBeenCalledWith({
          where: { id: auctionIdValue, outcome: 'DISPUTED' },
          data: { outcome: 'REFUNDED' },
        });
      });
    });

    describe('when the dispute update matches nothing', () => {
      it('returns not resolved without writing the ledger or the auction', async () => {
        prisma.dispute.updateMany.mockResolvedValue({ count: 0 });

        await expect(db.refund(input)).resolves.toEqual({ resolved: false });
        expect(prisma.escrowTransaction.createMany).not.toHaveBeenCalled();
        expect(prisma.auction.updateMany).not.toHaveBeenCalled();
        expect(recordStrike).not.toHaveBeenCalled();
      });
    });

    describe('when the auction update matches nothing', () => {
      it('returns not resolved', async () => {
        prisma.dispute.updateMany.mockResolvedValue({ count: 1 });
        prisma.escrowTransaction.createMany.mockResolvedValue({ count: 1 });
        prisma.auction.updateMany.mockResolvedValue({ count: 0 });

        await expect(db.refund(input)).resolves.toEqual({ resolved: false });
        expect(recordStrike).not.toHaveBeenCalled();
      });
    });

    describe('when the transaction fails', () => {
      it('rethrows the error', async () => {
        prisma.$transaction.mockRejectedValue(new Error('db down'));

        await expect(db.refund(input)).rejects.toThrow('db down');
      });
    });
  });

  describe('uphold', () => {
    const input = {
      disputeId: disputeIdValue,
      auctionId: auctionIdValue,
      outcome: 'PROOF_APPROVED' as const,
      bidderId: raisedByValue,
      paymentIntentId: stripePaymentIntentId('pi_123'),
      resolutionNotes: 'proof checks out',
      at,
    };

    beforeEach(() => {
      prisma.$transaction.mockImplementation((callback: unknown) =>
        (callback as (tx: unknown) => Promise<unknown>)(prisma),
      );
      prisma.escrowTransaction.count.mockResolvedValue(0);
      vi.mocked(recordStrike).mockReset();
      vi.mocked(recordBidderStrike).mockReset();
    });

    describe('when both writes match', () => {
      beforeEach(() => {
        prisma.dispute.updateMany.mockResolvedValue({ count: 1 });
        prisma.auction.updateMany.mockResolvedValue({ count: 1 });
      });

      it('records a dispute_lost strike for the disputing bidder', async () => {
        await db.uphold(input);

        expect(recordBidderStrike).toHaveBeenCalledWith(
          prisma,
          { bidderId: raisedByValue, auctionId: auctionIdValue, reason: BIDDER_STRIKE_REASON.DISPUTE_LOST },
          strikePolicy,
        );
      });

      it('returns resolved and restores the passed outcome', async () => {
        await expect(db.uphold(input)).resolves.toEqual({ resolved: true });

        expect(prisma.dispute.updateMany).toHaveBeenCalledWith({
          where: { id: disputeIdValue, status: { in: ['OPEN', 'ARBITRATION'] } },
          data: { status: 'RESOLVED_UPHELD', resolutionNotes: 'proof checks out', resolvedAt: at },
        });
        expect(prisma.escrowTransaction.count).toHaveBeenCalledWith({
          where: { stripePaymentIntentId: 'pi_123', type: 'REFUNDED' },
        });
        expect(prisma.auction.updateMany).toHaveBeenCalledWith({
          where: { id: auctionIdValue, outcome: 'DISPUTED' },
          data: { outcome: 'PROOF_APPROVED' },
        });
        expect(prisma.escrowTransaction.createMany).not.toHaveBeenCalled();
        expect(recordStrike).not.toHaveBeenCalled();
      });
    });

    describe('when a refunded ledger row exists for the payment intent', () => {
      beforeEach(() => {
        prisma.dispute.updateMany.mockResolvedValue({ count: 1 });
        prisma.escrowTransaction.count.mockResolvedValue(1);
      });

      it('returns blocked without flipping the auction', async () => {
        await expect(db.uphold(input)).resolves.toEqual({ resolved: false, blocked: true });
        expect(prisma.auction.updateMany).not.toHaveBeenCalled();
        expect(recordBidderStrike).not.toHaveBeenCalled();
      });
    });

    describe('when the auction compare-and-set misses', () => {
      it('returns not resolved without recording a strike', async () => {
        prisma.dispute.updateMany.mockResolvedValue({ count: 1 });
        prisma.auction.updateMany.mockResolvedValue({ count: 0 });

        await expect(db.uphold(input)).resolves.toEqual({ resolved: false });
        expect(recordBidderStrike).not.toHaveBeenCalled();
      });
    });

    describe('when there is no payment intent to guard', () => {
      it('skips the refunded-row check and resolves', async () => {
        prisma.dispute.updateMany.mockResolvedValue({ count: 1 });
        prisma.auction.updateMany.mockResolvedValue({ count: 1 });

        await expect(db.uphold({ ...input, paymentIntentId: null })).resolves.toEqual({ resolved: true });
        expect(prisma.escrowTransaction.count).not.toHaveBeenCalled();
      });
    });

    describe('when the dispute update matches nothing', () => {
      it('returns not resolved without touching the auction', async () => {
        prisma.dispute.updateMany.mockResolvedValue({ count: 0 });

        await expect(db.uphold(input)).resolves.toEqual({ resolved: false });
        expect(prisma.auction.updateMany).not.toHaveBeenCalled();
      });
    });

    describe('when the transaction fails', () => {
      it('rethrows the error', async () => {
        prisma.$transaction.mockRejectedValue(new Error('db down'));

        await expect(db.uphold(input)).rejects.toThrow('db down');
      });
    });
  });
});

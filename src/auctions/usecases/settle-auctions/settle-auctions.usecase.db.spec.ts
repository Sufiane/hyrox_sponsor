import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { recordBidderStrike } from '../../../bidders/bidder-strike-recorder.db';
import type { BidderStrikeConfig } from '../../../bidders/bidder-strike.config';
import { BIDDER_STRIKE_REASON } from '../../../common/bidder-strike-reason';
import { InvalidValueError } from '../../../common/domain-error';
import type { AthleteId, AuctionId, BidderId, BidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { stripePaymentIntentId, stripePaymentMethodId } from '../../../common/stripe-ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { SettleAuctionsUsecaseDb } from './settle-auctions.usecase.db';

vi.mock('../../../bidders/bidder-strike-recorder.db', () => ({ recordBidderStrike: vi.fn() }));

const now = new Date('2026-11-09T06:00:00Z');
const staleBefore = new Date('2026-11-09T05:55:00Z');
const raceDate = new Date('2026-11-14T15:00:00Z');
const auctionId = 'auction-1' as AuctionId;
const strikePolicy: BidderStrikeConfig = {
  tempBanThreshold: 3,
  permanentBanThreshold: 5,
  tempBanDays: 14,
  expiryDays: 180,
};
const strike = { bidderId: 'bidder-1' as BidderId, reason: BIDDER_STRIKE_REASON.PAYMENT_FAILED };
const bidId = 'bid-1' as BidId;

function escrowRow(type: string, paymentIntentId: string, captureBefore: Date | null = null): object {
  return { stripePaymentIntentId: paymentIntentId, type, amountCents: 5_000, captureBefore };
}

function bidRow(
  id: string,
  status: 'WON' | 'LOST',
  latest: object | null,
  card = true,
  pin: string | null = null,
  customerId: string | null = 'cus_1',
): object {
  return {
    id,
    bidderId: `bidder-${id}`,
    amountCents: 5_000,
    status,
    closeChargePaymentMethodId: pin,
    bidder: card
      ? { stripeCustomerId: customerId, defaultPaymentMethodId: 'pm_1' }
      : { stripeCustomerId: customerId, defaultPaymentMethodId: null },
    escrowTransactions: latest === null ? [] : [latest],
  };
}

describe('SettleAuctionsUsecaseDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let tx: DeepMockProxy<PrismaService>;
  let db: SettleAuctionsUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    tx = mockDeep<PrismaService>();
    prisma.$transaction.mockImplementation(((callback: (client: unknown) => unknown) => callback(tx)) as never);
    vi.mocked(recordBidderStrike).mockReset();
    db = new SettleAuctionsUsecaseDb(prisma, strikePolicy);
  });

  describe('findPending', () => {
    beforeEach(() => {
      prisma.auction.findMany.mockResolvedValue([{ id: 'auction-1' }] as never);
    });

    it('selects closed auctions awaiting payment whose lease is free', async () => {
      await db.findPending(staleBefore, null, 100);

      expect(prisma.auction.findMany).toHaveBeenCalledWith({
        where: {
          status: 'CLOSED',
          outcome: 'PAYMENT_PENDING',
          OR: [{ settlementClaimedAt: null }, { settlementClaimedAt: { lte: staleBefore } }],
        },
        select: { id: true },
        orderBy: { id: 'asc' },
        take: 100,
      });
    });

    it('returns the ids', async () => {
      await expect(db.findPending(staleBefore, null, 100)).resolves.toEqual(['auction-1']);
    });

    describe('when paging after an id', () => {
      it('selects ids strictly after it without a cursor', async () => {
        await db.findPending(staleBefore, 'auction-0' as AuctionId, 100);

        expect(prisma.auction.findMany).toHaveBeenCalledWith({
          where: {
            status: 'CLOSED',
            outcome: 'PAYMENT_PENDING',
            OR: [{ settlementClaimedAt: null }, { settlementClaimedAt: { lte: staleBefore } }],
            id: { gt: 'auction-0' },
          },
          select: { id: true },
          orderBy: { id: 'asc' },
          take: 100,
        });
      });
    });
  });

  describe('claim', () => {
    describe('when the lease is free', () => {
      beforeEach(() => {
        prisma.auction.updateMany.mockResolvedValue({ count: 1 });
      });

      it('takes the lease and counts the attempt under the pending predicate', async () => {
        await db.claim(auctionId, now, staleBefore);

        expect(prisma.auction.updateMany).toHaveBeenCalledWith({
          where: {
            id: auctionId,
            status: 'CLOSED',
            outcome: 'PAYMENT_PENDING',
            OR: [{ settlementClaimedAt: null }, { settlementClaimedAt: { lte: staleBefore } }],
          },
          data: { settlementClaimedAt: now, settlementAttempts: { increment: 1 } },
        });
      });

      it('returns true', async () => {
        await expect(db.claim(auctionId, now, staleBefore)).resolves.toBe(true);
      });
    });

    describe('when another instance holds the lease', () => {
      beforeEach(() => {
        prisma.auction.updateMany.mockResolvedValue({ count: 0 });
      });

      it('returns false', async () => {
        await expect(db.claim(auctionId, now, staleBefore)).resolves.toBe(false);
      });
    });
  });

  describe('releaseLease', () => {
    beforeEach(() => {
      prisma.auction.updateMany.mockResolvedValue({ count: 1 });
    });

    it('clears the lease only while the auction still awaits payment', async () => {
      await db.releaseLease(auctionId);

      expect(prisma.auction.updateMany).toHaveBeenCalledWith({
        where: { id: auctionId, status: 'CLOSED', outcome: 'PAYMENT_PENDING' },
        data: { settlementClaimedAt: null },
      });
    });
  });

  describe('findLeaseState', () => {
    describe('when the auction is gone', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue(null);
      });

      it('returns null', async () => {
        await expect(db.findLeaseState(auctionId)).resolves.toBeNull();
      });
    });

    describe('when the auction exists', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue({
          status: 'CLOSED',
          outcome: 'PAYMENT_PENDING',
          settlementClaimedAt: now,
        } as never);
      });

      it('selects only the status, outcome and lease', async () => {
        await db.findLeaseState(auctionId);

        expect(prisma.auction.findUnique).toHaveBeenCalledWith({
          where: { id: auctionId },
          select: { status: true, outcome: true, settlementClaimedAt: true },
        });
      });

      it('returns the raw state', async () => {
        await expect(db.findLeaseState(auctionId)).resolves.toEqual({
          status: 'CLOSED',
          outcome: 'PAYMENT_PENDING',
          settlementClaimedAt: now,
        });
      });
    });
  });

  describe('loadSettlement', () => {
    describe('when the auction is gone', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue(null);
      });

      it('returns null', async () => {
        await expect(db.loadSettlement(auctionId)).resolves.toBeNull();
      });
    });

    describe('when the winner holds an authorization and a loser was never released', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue({
          id: 'auction-1',
          settlementAttempts: 2,
          raceEntry: { raceDate },
          bids: [
            bidRow('bid-1', 'WON', escrowRow('AUTHORIZED', 'pi_1', new Date('2026-11-12T00:00:00Z'))),
            bidRow('bid-2', 'LOST', escrowRow('AUTHORIZED', 'pi_2')),
            bidRow('bid-3', 'LOST', escrowRow('VOIDED', 'pi_3')),
          ],
        } as never);
      });

      it('reads won and lost bids with their latest escrow row', async () => {
        await db.loadSettlement(auctionId);

        expect(prisma.auction.findUnique).toHaveBeenCalledWith({
          where: { id: auctionId },
          select: {
            id: true,
            settlementAttempts: true,
            raceEntry: { select: { raceDate: true } },
            bids: {
              where: { status: { in: ['WON', 'LOST'] } },
              select: {
                id: true,
                bidderId: true,
                amountCents: true,
                status: true,
                closeChargePaymentMethodId: true,
                bidder: { select: { stripeCustomerId: true, defaultPaymentMethodId: true } },
                escrowTransactions: {
                  orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                  take: 1,
                  select: { stripePaymentIntentId: true, type: true, amountCents: true, captureBefore: true },
                },
              },
            },
          },
        });
      });

      it('returns the branded settlement', async () => {
        await expect(db.loadSettlement(auctionId)).resolves.toEqual({
          auctionId,
          raceDate,
          attempt: 2,
          winner: { bidId: 'bid-1', bidderId: 'bidder-bid-1', amountCents: 5_000 },
          card: { customerId: 'cus_1', paymentMethodId: 'pm_1' },
          pinnedCard: null,
          hold: {
            paymentIntentId: 'pi_1',
            amountCents: 5_000,
            captureBefore: new Date('2026-11-12T00:00:00Z'),
          },
          staleHolds: [{ bidId: 'bid-2', paymentIntentId: 'pi_2', amountCents: 5_000 }],
        });
      });
    });

    describe('when the winner hold was already voided', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue({
          id: 'auction-1',
          settlementAttempts: 1,
          raceEntry: { raceDate },
          bids: [bidRow('bid-1', 'WON', escrowRow('VOIDED', 'pi_1'))],
        } as never);
      });

      it('returns no hold', async () => {
        await expect(db.loadSettlement(auctionId)).resolves.toMatchObject({ hold: null });
      });
    });

    describe('when the winner has no saved card', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue({
          id: 'auction-1',
          settlementAttempts: 1,
          raceEntry: { raceDate },
          bids: [bidRow('bid-1', 'WON', null, false)],
        } as never);
      });

      it('returns no card and no hold', async () => {
        await expect(db.loadSettlement(auctionId)).resolves.toMatchObject({ card: null, hold: null });
      });
    });

    describe('when no bid won', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue({
          id: 'auction-1',
          settlementAttempts: 1,
          raceEntry: { raceDate },
          bids: [],
        } as never);
      });

      it('returns no winner and no card', async () => {
        await expect(db.loadSettlement(auctionId)).resolves.toMatchObject({
          winner: null,
          card: null,
          pinnedCard: null,
          hold: null,
        });
      });
    });

    describe('when the winner is already pinned', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue({
          id: 'auction-1',
          settlementAttempts: 2,
          raceEntry: { raceDate },
          bids: [bidRow('bid-1', 'WON', null, true, 'pm_pinned')],
        } as never);
      });

      it('returns the pinned card', async () => {
        await expect(db.loadSettlement(auctionId)).resolves.toMatchObject({
          pinnedCard: { customerId: 'cus_1', paymentMethodId: 'pm_pinned' },
        });
      });
    });

    describe('when the winner is pinned but has no customer', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue({
          id: 'auction-1',
          settlementAttempts: 2,
          raceEntry: { raceDate },
          bids: [bidRow('bid-1', 'WON', null, true, 'pm_pinned', null)],
        } as never);
      });

      it('returns no pinned card', async () => {
        await expect(db.loadSettlement(auctionId)).resolves.toMatchObject({ pinnedCard: null });
      });
    });

    describe('when the winner has no saved card but is pinned', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue({
          id: 'auction-1',
          settlementAttempts: 2,
          raceEntry: { raceDate },
          bids: [bidRow('bid-1', 'WON', null, false, 'pm_pinned')],
        } as never);
      });

      it('returns the pinned card without a live card', async () => {
        await expect(db.loadSettlement(auctionId)).resolves.toMatchObject({
          card: null,
          pinnedCard: { customerId: 'cus_1', paymentMethodId: 'pm_pinned' },
        });
      });
    });
  });

  describe('pinCloseChargeCard', () => {
    const paymentMethodId = stripePaymentMethodId('pm_1');

    describe('when the bid has no pin yet', () => {
      beforeEach(() => {
        prisma.bid.updateMany.mockResolvedValue({ count: 1 });
      });

      it('pins the given card with a null predicate', async () => {
        await db.pinCloseChargeCard(bidId, paymentMethodId);

        expect(prisma.bid.updateMany).toHaveBeenCalledWith({
          where: { id: bidId, closeChargePaymentMethodId: null },
          data: { closeChargePaymentMethodId: 'pm_1' },
        });
      });

      it('returns the pinned id', async () => {
        await expect(db.pinCloseChargeCard(bidId, paymentMethodId)).resolves.toBe('pm_1');
      });
    });

    describe('when the bid already has a pin', () => {
      beforeEach(() => {
        prisma.bid.updateMany.mockResolvedValue({ count: 0 });
        prisma.bid.findUnique.mockResolvedValue({ closeChargePaymentMethodId: 'pm_stored' } as never);
      });

      it('reads the stored pin', async () => {
        await db.pinCloseChargeCard(bidId, paymentMethodId);

        expect(prisma.bid.findUnique).toHaveBeenCalledWith({
          where: { id: bidId },
          select: { closeChargePaymentMethodId: true },
        });
      });

      it('returns the stored pin instead of the input', async () => {
        await expect(db.pinCloseChargeCard(bidId, paymentMethodId)).resolves.toBe('pm_stored');
      });
    });

    describe('when the re-read finds nothing', () => {
      beforeEach(() => {
        prisma.bid.updateMany.mockResolvedValue({ count: 0 });
        prisma.bid.findUnique.mockResolvedValue(null);
      });

      it('throws bid_not_found', async () => {
        await expect(db.pinCloseChargeCard(bidId, paymentMethodId)).rejects.toThrow('bid_not_found');
      });

      it('throws InvalidValueError', async () => {
        await expect(db.pinCloseChargeCard(bidId, paymentMethodId)).rejects.toBeInstanceOf(InvalidValueError);
      });
    });

    describe('when the re-read still finds no pin', () => {
      beforeEach(() => {
        prisma.bid.updateMany.mockResolvedValue({ count: 0 });
        prisma.bid.findUnique.mockResolvedValue({ closeChargePaymentMethodId: null } as never);
      });

      it('throws bid_not_found', async () => {
        await expect(db.pinCloseChargeCard(bidId, paymentMethodId)).rejects.toThrow('bid_not_found');
      });
    });
  });

  describe('markPaid', () => {
    const paid = {
      auctionId,
      bidId: 'bid-1' as BidId,
      paymentIntentId: stripePaymentIntentId('pi_1'),
      amountCents: cents(5_000),
      proofDeadlineAt: new Date('2026-11-16T15:00:00Z'),
    };

    beforeEach(() => {
      tx.auction.updateMany.mockResolvedValue({ count: 1 });
    });

    it('records CAPTURED and skips duplicates', async () => {
      await db.markPaid(paid);

      expect(tx.escrowTransaction.createMany).toHaveBeenCalledWith({
        data: [{ bidId: 'bid-1', stripePaymentIntentId: 'pi_1', type: 'CAPTURED', amountCents: 5_000 }],
        skipDuplicates: true,
      });
    });

    it('moves the pending auction to awaiting proof and frees the lease', async () => {
      await db.markPaid(paid);

      expect(tx.auction.updateMany).toHaveBeenCalledWith({
        where: { id: auctionId, outcome: { in: ['PAYMENT_PENDING', 'PAYMENT_ACTION_REQUIRED'] } },
        data: {
          outcome: 'AWAITING_PROOF',
          proofDeadlineAt: paid.proofDeadlineAt,
          settlementClaimedAt: null,
          paymentActionDeadlineAt: null,
          paymentActionIntentId: null,
        },
      });
    });

    it('returns true', async () => {
      await expect(db.markPaid(paid)).resolves.toBe(true);
    });

    describe('when the auction already left PAYMENT_PENDING', () => {
      beforeEach(() => {
        tx.auction.updateMany.mockResolvedValue({ count: 0 });
      });

      it('returns false', async () => {
        await expect(db.markPaid(paid)).resolves.toBe(false);
      });
    });
  });

  describe('markActionRequired', () => {
    const waiting = {
      auctionId,
      paymentIntentId: stripePaymentIntentId('pi_1'),
      deadlineAt: new Date('2026-11-10T06:00:00Z'),
    };

    beforeEach(() => {
      prisma.auction.updateMany.mockResolvedValue({ count: 1 });
    });

    it('moves the pending auction to the waiting state and frees the lease', async () => {
      await db.markActionRequired(waiting);

      expect(prisma.auction.updateMany).toHaveBeenCalledWith({
        where: { id: auctionId, status: 'CLOSED', outcome: 'PAYMENT_PENDING' },
        data: {
          outcome: 'PAYMENT_ACTION_REQUIRED',
          paymentActionDeadlineAt: waiting.deadlineAt,
          paymentActionIntentId: 'pi_1',
          settlementClaimedAt: null,
        },
      });
    });

    it('returns true', async () => {
      await expect(db.markActionRequired(waiting)).resolves.toBe(true);
    });

    describe('when the auction already left PAYMENT_PENDING', () => {
      beforeEach(() => {
        prisma.auction.updateMany.mockResolvedValue({ count: 0 });
      });

      it('returns false', async () => {
        await expect(db.markActionRequired(waiting)).resolves.toBe(false);
      });
    });
  });

  describe('markPaymentFailed', () => {
    beforeEach(() => {
      tx.auction.updateMany.mockResolvedValue({ count: 1 });
      tx.bid.updateMany.mockResolvedValue({ count: 1 });
    });

    describe('when the failed bid was not WON', () => {
      beforeEach(() => {
        tx.bid.updateMany.mockResolvedValue({ count: 0 });
      });

      it('rolls the transaction back and returns false', async () => {
        await expect(db.markPaymentFailed({ auctionId, failedBidId: bidId, failedCharge: null })).resolves.toBe(false);
      });
    });

    it('moves the auction to PAYMENT_FAILED and clears the action columns', async () => {
      await db.markPaymentFailed({ auctionId, failedBidId: bidId, failedCharge: null });

      expect(tx.auction.updateMany).toHaveBeenCalledWith({
        where: { id: auctionId, outcome: { in: ['PAYMENT_PENDING', 'PAYMENT_ACTION_REQUIRED'] } },
        data: {
          outcome: 'PAYMENT_FAILED',
          settlementClaimedAt: null,
          paymentActionDeadlineAt: null,
          paymentActionIntentId: null,
        },
      });
    });

    describe('when the failed bid is known', () => {
      it('flips it from WON to PAYMENT_FAILED', async () => {
        await db.markPaymentFailed({ auctionId, failedBidId: bidId, failedCharge: null });

        expect(tx.bid.updateMany).toHaveBeenCalledWith({
          where: { id: bidId, auctionId, status: 'WON' },
          data: { status: 'PAYMENT_FAILED' },
        });
      });
    });

    describe('when the auction already left PAYMENT_PENDING', () => {
      beforeEach(() => {
        tx.auction.updateMany.mockResolvedValue({ count: 0 });
      });

      it('returns false and leaves the bid alone', async () => {
        await expect(db.markPaymentFailed({ auctionId, failedBidId: bidId, failedCharge: null })).resolves.toBe(false);

        expect(tx.bid.updateMany).not.toHaveBeenCalled();
      });
    });

    describe('when a strike is charged', () => {
      it('records it for the bidder after both compare-and-sets match', async () => {
        await db.markPaymentFailed({ auctionId, failedBidId: bidId, failedCharge: null, strike });

        expect(recordBidderStrike).toHaveBeenCalledWith(
          tx,
          { bidderId: strike.bidderId, auctionId, reason: BIDDER_STRIKE_REASON.PAYMENT_FAILED },
          strikePolicy,
        );
      });

      describe('and the bid compare-and-set misses', () => {
        beforeEach(() => {
          tx.bid.updateMany.mockResolvedValue({ count: 0 });
        });

        it('records nothing', async () => {
          await db.markPaymentFailed({ auctionId, failedBidId: bidId, failedCharge: null, strike });

          expect(recordBidderStrike).not.toHaveBeenCalled();
        });
      });

      describe('and the auction compare-and-set misses', () => {
        beforeEach(() => {
          tx.auction.updateMany.mockResolvedValue({ count: 0 });
        });

        it('records nothing', async () => {
          await db.markPaymentFailed({ auctionId, failedBidId: bidId, failedCharge: null, strike });

          expect(recordBidderStrike).not.toHaveBeenCalled();
        });
      });

      describe('and the recorder fails', () => {
        beforeEach(() => {
          vi.mocked(recordBidderStrike).mockRejectedValue(new Error('bidder_not_found'));
        });

        it('rejects so the transaction rolls back', async () => {
          await expect(
            db.markPaymentFailed({ auctionId, failedBidId: bidId, failedCharge: null, strike }),
          ).rejects.toThrow('bidder_not_found');
        });
      });
    });

    describe('when no strike is charged', () => {
      it('records nothing', async () => {
        await db.markPaymentFailed({ auctionId, failedBidId: bidId, failedCharge: null });

        expect(recordBidderStrike).not.toHaveBeenCalled();
      });
    });

    describe('when there is no failed bid', () => {
      it('flips no bid', async () => {
        await db.markPaymentFailed({ auctionId, failedBidId: null, failedCharge: null });

        expect(tx.bid.updateMany).not.toHaveBeenCalled();
      });

      it('records no strike', async () => {
        await db.markPaymentFailed({ auctionId, failedBidId: null, failedCharge: null });

        expect(recordBidderStrike).not.toHaveBeenCalled();
      });
    });

    describe('when there is no failed charge', () => {
      it('writes no escrow row', async () => {
        await db.markPaymentFailed({ auctionId, failedBidId: null, failedCharge: null });

        expect(tx.escrowTransaction.createMany).not.toHaveBeenCalled();
      });

      it('returns true', async () => {
        await expect(db.markPaymentFailed({ auctionId, failedBidId: null, failedCharge: null })).resolves.toBe(true);
      });
    });
  });

  describe('findFallbackCandidate', () => {
    describe('when a bidder already has a failed bid', () => {
      beforeEach(() => {
        prisma.bid.findMany
          .mockResolvedValueOnce([{ bidderId: 'bidder-a' }, { bidderId: 'bidder-b' }] as never)
          .mockResolvedValueOnce([
            { bidderId: 'bidder-c', fallbackConsentVersion: '2026-12-03' },
            { bidderId: 'bidder-d', fallbackConsentVersion: null },
          ] as never);
        prisma.bid.findFirst.mockResolvedValue({ id: 'bid-9', bidderId: 'bidder-c', amountCents: 4_000 } as never);
      });

      it('looks at each bidder latest bid for consent', async () => {
        await db.findFallbackCandidate(auctionId, 'bidder-w' as BidderId);

        expect(prisma.bid.findMany).toHaveBeenNthCalledWith(2, {
          where: { auctionId },
          distinct: ['bidderId'],
          orderBy: [{ bidderId: 'asc' }, { placedAt: 'desc' }, { id: 'desc' }],
          select: { bidderId: true, fallbackConsentVersion: true },
        });
      });

      it('queries consented lost bids of untried bidders, excluding the failing bidder, with a saved card, best first', async () => {
        await db.findFallbackCandidate(auctionId, 'bidder-w' as BidderId);

        expect(prisma.bid.findFirst).toHaveBeenCalledWith({
          where: {
            auctionId,
            status: 'LOST',
            fallbackConsentVersion: { not: null },
            bidderId: { in: ['bidder-c'], notIn: ['bidder-a', 'bidder-b', 'bidder-w'] },
            bidder: { stripeCustomerId: { not: null }, defaultPaymentMethodId: { not: null } },
          },
          orderBy: [{ amountCents: 'desc' }, { placedAt: 'asc' }, { id: 'asc' }],
          select: { id: true, bidderId: true, amountCents: true },
        });
      });

      it('returns the candidate and the failed attempt count', async () => {
        await expect(db.findFallbackCandidate(auctionId, 'bidder-w' as BidderId)).resolves.toEqual({
          candidate: { bidId: 'bid-9', bidderId: 'bidder-c' as BidderId, amountCents: 4_000 },
          failedAttempts: 2,
        });
      });
    });

    describe('when nobody is eligible', () => {
      it('returns no candidate', async () => {
        prisma.bid.findMany.mockResolvedValue([]);
        prisma.bid.findFirst.mockResolvedValue(null);

        await expect(db.findFallbackCandidate(auctionId, 'bidder-w' as BidderId)).resolves.toEqual({
          candidate: null,
          failedAttempts: 0,
        });
      });
    });
  });

  describe('handOver', () => {
    const nextBidId = 'bid-2' as BidId;

    beforeEach(() => {
      tx.bid.updateMany.mockResolvedValue({ count: 1 });
      tx.auction.updateMany.mockResolvedValue({ count: 1 });
    });

    describe('when every compare-and-set matches', () => {
      it('guards each row by its expected status', async () => {
        await expect(db.handOver({ auctionId, failedBidId: bidId, failedCharge: null, nextBidId })).resolves.toBe(
          'handed_over',
        );

        expect(tx.bid.updateMany).toHaveBeenNthCalledWith(1, {
          where: { id: bidId, auctionId, status: 'WON' },
          data: { status: 'PAYMENT_FAILED' },
        });
        expect(tx.bid.updateMany).toHaveBeenNthCalledWith(2, {
          where: { id: nextBidId, auctionId, status: 'LOST' },
          data: { status: 'WON' },
        });
        expect(tx.auction.updateMany).toHaveBeenCalledWith({
          where: { id: auctionId, outcome: { in: ['PAYMENT_PENDING', 'PAYMENT_ACTION_REQUIRED'] } },
          data: {
            outcome: 'PAYMENT_PENDING',
            settlementClaimedAt: null,
            settlementAttempts: 0,
            paymentActionDeadlineAt: null,
            paymentActionIntentId: null,
          },
        });
      });

      it('writes no escrow row without a failed charge', async () => {
        await db.handOver({ auctionId, failedBidId: bidId, failedCharge: null, nextBidId });

        expect(tx.escrowTransaction.createMany).not.toHaveBeenCalled();
      });
    });

    describe('when a strike is charged', () => {
      it('records it for the bidder after every compare-and-set matches', async () => {
        await db.handOver({ auctionId, failedBidId: bidId, failedCharge: null, nextBidId, strike });

        expect(recordBidderStrike).toHaveBeenCalledWith(
          tx,
          { bidderId: strike.bidderId, auctionId, reason: BIDDER_STRIKE_REASON.PAYMENT_FAILED },
          strikePolicy,
        );
      });

      describe('and the auction compare-and-set misses', () => {
        beforeEach(() => {
          tx.auction.updateMany.mockResolvedValue({ count: 0 });
        });

        it('records nothing', async () => {
          await db.handOver({ auctionId, failedBidId: bidId, failedCharge: null, nextBidId, strike });

          expect(recordBidderStrike).not.toHaveBeenCalled();
        });
      });

      describe('and the candidate was promoted by nobody', () => {
        beforeEach(() => {
          tx.bid.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
        });

        it('records nothing', async () => {
          await db.handOver({ auctionId, failedBidId: bidId, failedCharge: null, nextBidId, strike });

          expect(recordBidderStrike).not.toHaveBeenCalled();
        });
      });
    });

    describe('when no strike is charged', () => {
      it('records nothing', async () => {
        await db.handOver({ auctionId, failedBidId: bidId, failedCharge: null, nextBidId });

        expect(recordBidderStrike).not.toHaveBeenCalled();
      });
    });

    describe('when the auction compare-and-set misses', () => {
      beforeEach(() => {
        tx.auction.updateMany.mockResolvedValue({ count: 0 });
      });

      it('returns conflict', async () => {
        await expect(db.handOver({ auctionId, failedBidId: bidId, failedCharge: null, nextBidId })).resolves.toBe(
          'conflict',
        );
      });
    });

    describe('when only the candidate compare-and-set misses', () => {
      beforeEach(() => {
        tx.bid.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
      });

      it('returns candidate_unavailable', async () => {
        await expect(db.handOver({ auctionId, failedBidId: bidId, failedCharge: null, nextBidId })).resolves.toBe(
          'candidate_unavailable',
        );
      });
    });

    describe('when the failed bid compare-and-set misses', () => {
      beforeEach(() => {
        tx.bid.updateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 0 });
      });

      it('returns conflict', async () => {
        await expect(db.handOver({ auctionId, failedBidId: bidId, failedCharge: null, nextBidId })).resolves.toBe(
          'conflict',
        );
      });
    });

    describe('when the transaction fails for another reason', () => {
      beforeEach(() => {
        tx.bid.updateMany.mockRejectedValue(new Error('db down'));
      });

      it('rethrows', async () => {
        await expect(db.handOver({ auctionId, failedBidId: bidId, failedCharge: null, nextBidId })).rejects.toThrow(
          'db down',
        );
      });
    });
  });

  describe('loadNotificationContext', () => {
    const auctionRow = {
      zone: 'LEFT_PEC',
      proofDeadlineAt: new Date('2026-11-16T10:00:00Z'),
      paymentActionDeadlineAt: new Date('2026-11-15T10:00:00Z'),
      raceEntry: {
        raceDate: new Date('2026-11-14T10:00:00Z'),
        race: { name: 'Hyrox London', timezone: 'Europe/London' },
        athleteId: 'athlete-1',
        athlete: {
          name: 'Alex Runner',
          email: 'alex@example.com',
          stripeConnectAccountId: 'acct_1',
          stripeConnectDetailsSubmitted: true,
          stripeConnectPayoutsEnabled: true,
        },
      },
      bids: [{ amountCents: 5_000, bidder: { email: 'sponsor@example.com' } }],
      _count: { bids: 0 },
    };

    describe('when the bid belongs to the auction', () => {
      it('selects the bid by id regardless of status', async () => {
        prisma.auction.findUnique.mockResolvedValue(auctionRow as never);

        await db.loadNotificationContext(auctionId, bidId);

        expect(prisma.auction.findUnique).toHaveBeenCalledWith(
          expect.objectContaining({
            where: { id: auctionId },
            select: expect.objectContaining({ bids: expect.objectContaining({ where: { id: bidId }, take: 1 }) }),
          }),
        );
      });

      it('maps recipients, amount and race details', async () => {
        prisma.auction.findUnique.mockResolvedValue(auctionRow as never);

        await expect(db.loadNotificationContext(auctionId, bidId)).resolves.toEqual({
          auctionId,
          bidId,
          zone: 'LEFT_PEC',
          raceName: 'Hyrox London',
          raceTimezone: 'Europe/London',
          raceDate: auctionRow.raceEntry.raceDate,
          proofDeadlineAt: auctionRow.proofDeadlineAt,
          actionDeadlineAt: auctionRow.paymentActionDeadlineAt,
          recoveryLink: null,
          amountCents: 5_000,
          athlete: { name: 'Alex Runner', email: 'alex@example.com' },
          athleteId: 'athlete-1' as AthleteId,
          payoutStatus: 'READY',
          bidderEmail: 'sponsor@example.com',
          isFallback: false,
        });
      });
    });

    describe.each([
      { label: 'has no Connect account', connect: { id: null, details: false, payouts: false }, status: 'NOT_STARTED' },
      {
        label: 'has not submitted details',
        connect: { id: 'acct_1', details: false, payouts: false },
        status: 'INCOMPLETE',
      },
      { label: 'has payouts disabled', connect: { id: 'acct_1', details: true, payouts: false }, status: 'RESTRICTED' },
      { label: 'is fully set up', connect: { id: 'acct_1', details: true, payouts: true }, status: 'READY' },
    ])('when the athlete $label', ({ connect, status }) => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue({
          ...auctionRow,
          raceEntry: {
            ...auctionRow.raceEntry,
            athlete: {
              ...auctionRow.raceEntry.athlete,
              stripeConnectAccountId: connect.id,
              stripeConnectDetailsSubmitted: connect.details,
              stripeConnectPayoutsEnabled: connect.payouts,
            },
          },
        } as never);
      });

      it('maps the payout status', async () => {
        await expect(db.loadNotificationContext(auctionId, bidId)).resolves.toEqual(
          expect.objectContaining({ payoutStatus: status }),
        );
      });
    });

    describe('when loading the athlete', () => {
      it('selects the Connect readiness columns and the athlete id', async () => {
        prisma.auction.findUnique.mockResolvedValue(auctionRow as never);

        await db.loadNotificationContext(auctionId, bidId);

        expect(prisma.auction.findUnique).toHaveBeenCalledWith(
          expect.objectContaining({
            select: expect.objectContaining({
              raceEntry: {
                select: expect.objectContaining({
                  athleteId: true,
                  athlete: {
                    select: {
                      name: true,
                      email: true,
                      stripeConnectAccountId: true,
                      stripeConnectDetailsSubmitted: true,
                      stripeConnectPayoutsEnabled: true,
                    },
                  },
                }),
              },
            }),
          }),
        );
      });
    });

    describe('when another bid on the auction already failed payment', () => {
      it('flags the context as a fallback', async () => {
        prisma.auction.findUnique.mockResolvedValue({ ...auctionRow, _count: { bids: 1 } } as never);

        await expect(db.loadNotificationContext(auctionId, bidId)).resolves.toEqual(
          expect.objectContaining({ isFallback: true }),
        );
      });

      it('counts only other PAYMENT_FAILED bids', async () => {
        prisma.auction.findUnique.mockResolvedValue(auctionRow as never);

        await db.loadNotificationContext(auctionId, bidId);

        expect(prisma.auction.findUnique).toHaveBeenCalledWith(
          expect.objectContaining({
            select: expect.objectContaining({
              _count: { select: { bids: { where: { status: 'PAYMENT_FAILED', id: { not: bidId } } } } },
            }),
          }),
        );
      });
    });

    describe('when the bid is not on the auction', () => {
      it('returns null', async () => {
        prisma.auction.findUnique.mockResolvedValue({ ...auctionRow, bids: [] } as never);

        await expect(db.loadNotificationContext(auctionId, bidId)).resolves.toBeNull();
      });
    });

    describe('when the auction does not exist', () => {
      it('returns null', async () => {
        prisma.auction.findUnique.mockResolvedValue(null);

        await expect(db.loadNotificationContext(auctionId, bidId)).resolves.toBeNull();
      });
    });
  });
});

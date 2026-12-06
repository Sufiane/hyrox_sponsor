import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { AthleteId, AuctionId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { stripeTransferId } from '../../../common/stripe-ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { PayoutAuctionsUsecaseDb } from './payout-auctions.usecase.db';

const now = new Date('2026-11-09T06:00:00Z');
const staleBefore = new Date('2026-11-09T05:55:00Z');
const verifiedAt = new Date('2026-11-01T00:00:00Z');
const auctionId = 'auction-1' as AuctionId;
const athleteId = 'athlete-1' as AthleteId;
const lease = { OR: [{ payoutClaimedAt: null }, { payoutClaimedAt: { lte: staleBefore } }] };
const eligibleAthlete = {
  emailVerifiedAt: { not: null },
  isBanned: false,
  stripeConnectAccountId: { not: null },
  stripeConnectDetailsSubmitted: true,
  stripeConnectPayoutsEnabled: true,
};

function auctionRow(bids: object[]): object {
  return {
    id: 'auction-1',
    payoutAttempts: 1,
    zone: 'LEFT_PEC',
    raceEntry: {
      race: { name: 'Race 1' },
      athlete: {
        id: 'athlete-1',
        name: 'Athlete 1',
        email: 'Athlete-1@Example.com',
        emailVerifiedAt: verifiedAt,
        isBanned: false,
        stripeConnectAccountId: 'acct_1',
        stripeConnectDetailsSubmitted: true,
        stripeConnectPayoutsEnabled: true,
      },
    },
    bids,
  };
}

function wonBidRow(escrows: object[]): object {
  return { id: 'bid-1', amountCents: 10_000, escrowTransactions: escrows };
}

function capturedRow(): object {
  return { stripePaymentIntentId: 'pi_1', amountCents: 10_000 };
}

describe('PayoutAuctionsUsecaseDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let tx: DeepMockProxy<PrismaService>;
  let db: PayoutAuctionsUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    tx = mockDeep<PrismaService>();
    prisma.$transaction.mockImplementation(((callback: (client: unknown) => unknown) => callback(tx)) as never);
    db = new PayoutAuctionsUsecaseDb(prisma);
  });

  describe('findDue', () => {
    beforeEach(() => {
      prisma.auction.findMany.mockResolvedValue([{ id: 'auction-1' }] as never);
    });

    it('selects proof-approved auctions whose lease is free and whose athlete is payout-eligible', async () => {
      await db.findDue(staleBefore, null, 100);

      expect(prisma.auction.findMany).toHaveBeenCalledWith({
        where: {
          status: 'CLOSED',
          outcome: 'PROOF_APPROVED',
          ...lease,
          raceEntry: { athlete: eligibleAthlete },
        },
        select: { id: true },
        orderBy: { id: 'asc' },
        take: 100,
      });
    });

    it('returns the ids', async () => {
      await expect(db.findDue(staleBefore, null, 100)).resolves.toEqual(['auction-1']);
    });

    describe('when paging after an id', () => {
      it('selects ids strictly after it', async () => {
        await db.findDue(staleBefore, 'auction-0' as AuctionId, 100);

        expect(prisma.auction.findMany).toHaveBeenCalledWith({
          where: {
            status: 'CLOSED',
            outcome: 'PROOF_APPROVED',
            ...lease,
            raceEntry: { athlete: eligibleAthlete },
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

      it('takes the lease and counts the attempt under the eligibility predicate', async () => {
        await db.claim(auctionId, now, staleBefore);

        expect(prisma.auction.updateMany).toHaveBeenCalledWith({
          where: {
            id: auctionId,
            status: 'CLOSED',
            outcome: 'PROOF_APPROVED',
            ...lease,
            raceEntry: { athlete: eligibleAthlete },
          },
          data: { payoutClaimedAt: now, payoutAttempts: { increment: 1 } },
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

  describe('releaseClaim', () => {
    beforeEach(() => {
      prisma.auction.updateMany.mockResolvedValue({ count: 1 });
    });

    it('clears the lease without touching the attempt count', async () => {
      await db.releaseClaim(auctionId);

      expect(prisma.auction.updateMany).toHaveBeenCalledWith({
        where: { id: auctionId },
        data: { payoutClaimedAt: null },
      });
    });
  });

  describe('loadPayout', () => {
    describe('when the auction is gone', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue(null);
      });

      it('returns null', async () => {
        await expect(db.loadPayout(auctionId)).resolves.toBeNull();
      });
    });

    describe('when the won bid holds a captured escrow row', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue(auctionRow([wonBidRow([capturedRow()])]) as never);
      });

      it('reads attempts, zone, race name, athlete and the won bid captured escrow', async () => {
        await db.loadPayout(auctionId);

        expect(prisma.auction.findUnique).toHaveBeenCalledWith({
          where: { id: auctionId },
          select: {
            id: true,
            payoutAttempts: true,
            zone: true,
            raceEntry: {
              select: {
                race: { select: { name: true } },
                athlete: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                    emailVerifiedAt: true,
                    isBanned: true,
                    stripeConnectAccountId: true,
                    stripeConnectDetailsSubmitted: true,
                    stripeConnectPayoutsEnabled: true,
                  },
                },
              },
            },
            bids: {
              where: { status: 'WON' },
              orderBy: { id: 'asc' },
              take: 1,
              select: {
                id: true,
                amountCents: true,
                escrowTransactions: {
                  where: { type: 'CAPTURED' },
                  orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                  take: 1,
                  select: { stripePaymentIntentId: true, amountCents: true },
                },
              },
            },
          },
        });
      });

      it('returns the branded payout target', async () => {
        await expect(db.loadPayout(auctionId)).resolves.toEqual({
          auctionId,
          attempt: 1,
          zone: 'LEFT_PEC',
          raceName: 'Race 1',
          athlete: {
            athleteId,
            name: 'Athlete 1',
            email: 'athlete-1@example.com',
            emailVerifiedAt: verifiedAt,
            isBanned: false,
            connectAccountId: 'acct_1',
            detailsSubmitted: true,
            payoutsEnabled: true,
          },
          wonBid: { bidId: 'bid-1', amountCents: 10_000 },
          captured: { paymentIntentId: 'pi_1', amountCents: 10_000 },
        });
      });
    });

    describe('when no bid won', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue(auctionRow([]) as never);
      });

      it('returns a null won bid and a null captured escrow', async () => {
        await expect(db.loadPayout(auctionId)).resolves.toMatchObject({ wonBid: null, captured: null });
      });
    });

    describe('when the won bid has no captured escrow yet', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue(auctionRow([wonBidRow([])]) as never);
      });

      it('returns the won bid and a null captured escrow', async () => {
        await expect(db.loadPayout(auctionId)).resolves.toMatchObject({
          wonBid: { bidId: 'bid-1', amountCents: 10_000 },
          captured: null,
        });
      });
    });
  });

  describe('markCompleted', () => {
    const input = {
      auctionId,
      athleteId,
      commissionCents: cents(1_500),
      lifetimeIncrementCents: cents(10_000),
      stripeTransferId: stripeTransferId('tr_1'),
      paidOutAt: now,
    };

    beforeEach(() => {
      tx.auction.updateMany.mockResolvedValue({ count: 1 });
    });

    it('moves the proof-approved auction to completed and stores the payout fields', async () => {
      await db.markCompleted(input);

      expect(tx.auction.updateMany).toHaveBeenCalledWith({
        where: { id: auctionId, status: 'CLOSED', outcome: 'PROOF_APPROVED' },
        data: {
          outcome: 'COMPLETED',
          commissionCents: 1_500,
          stripeTransferId: 'tr_1',
          paidOutAt: now,
          payoutClaimedAt: null,
        },
      });
    });

    it('increments the athlete lifetime sponsorship total', async () => {
      await db.markCompleted(input);

      expect(tx.athlete.update).toHaveBeenCalledWith({
        where: { id: athleteId },
        data: { lifetimeSponsorshipCents: { increment: 10_000 } },
      });
    });

    it('returns true', async () => {
      await expect(db.markCompleted(input)).resolves.toBe(true);
    });

    describe('when the auction already left PROOF_APPROVED', () => {
      beforeEach(() => {
        tx.auction.updateMany.mockResolvedValue({ count: 0 });
      });

      it('returns false and leaves the athlete total alone', async () => {
        await expect(db.markCompleted(input)).resolves.toBe(false);

        expect(tx.athlete.update).not.toHaveBeenCalled();
      });
    });
  });
});

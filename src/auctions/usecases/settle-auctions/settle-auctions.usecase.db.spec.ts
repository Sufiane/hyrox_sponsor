import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { AuctionId, BidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { SettleAuctionsUsecaseDb } from './settle-auctions.usecase.db';

const now = new Date('2026-11-09T06:00:00Z');
const staleBefore = new Date('2026-11-09T05:55:00Z');
const raceDate = new Date('2026-11-14T15:00:00Z');
const auctionId = 'auction-1' as AuctionId;

function escrowRow(type: string, paymentIntentId: string, captureBefore: Date | null = null): object {
  return { stripePaymentIntentId: paymentIntentId, type, amountCents: 5_000, captureBefore };
}

function bidRow(id: string, status: 'WON' | 'LOST', latest: object | null, card = true): object {
  return {
    id,
    bidderId: `bidder-${id}`,
    amountCents: 5_000,
    status,
    bidder: card
      ? { stripeCustomerId: 'cus_1', defaultPaymentMethodId: 'pm_1' }
      : { stripeCustomerId: 'cus_1', defaultPaymentMethodId: null },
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
    db = new SettleAuctionsUsecaseDb(prisma);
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
        await expect(db.loadSettlement(auctionId)).resolves.toMatchObject({ winner: null, card: null, hold: null });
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
        where: { id: auctionId, outcome: 'PAYMENT_PENDING' },
        data: { outcome: 'AWAITING_PROOF', proofDeadlineAt: paid.proofDeadlineAt, settlementClaimedAt: null },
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

  describe('markPaymentFailed', () => {
    beforeEach(() => {
      tx.auction.updateMany.mockResolvedValue({ count: 1 });
    });

    describe('when a failed charge is known', () => {
      const failedCharge = {
        bidId: 'bid-1' as BidId,
        paymentIntentId: stripePaymentIntentId('pi_9'),
        amountCents: cents(5_000),
      };

      it('records FAILED and skips duplicates', async () => {
        await db.markPaymentFailed({ auctionId, failedCharge });

        expect(tx.escrowTransaction.createMany).toHaveBeenCalledWith({
          data: [{ bidId: 'bid-1', stripePaymentIntentId: 'pi_9', type: 'FAILED', amountCents: 5_000 }],
          skipDuplicates: true,
        });
      });

      it('moves the pending auction to PAYMENT_FAILED and frees the lease', async () => {
        await db.markPaymentFailed({ auctionId, failedCharge });

        expect(tx.auction.updateMany).toHaveBeenCalledWith({
          where: { id: auctionId, outcome: 'PAYMENT_PENDING' },
          data: { outcome: 'PAYMENT_FAILED', settlementClaimedAt: null },
        });
      });
    });

    describe('when there is no failed charge', () => {
      it('writes no escrow row', async () => {
        await db.markPaymentFailed({ auctionId, failedCharge: null });

        expect(tx.escrowTransaction.createMany).not.toHaveBeenCalled();
      });

      it('returns true', async () => {
        await expect(db.markPaymentFailed({ auctionId, failedCharge: null })).resolves.toBe(true);
      });
    });
  });

  describe('loadNotificationContext', () => {
    const auctionRow = {
      zone: 'LEFT_PEC',
      proofDeadlineAt: new Date('2026-11-16T10:00:00Z'),
      raceEntry: {
        raceDate: new Date('2026-11-14T10:00:00Z'),
        race: { name: 'Hyrox London', timezone: 'Europe/London' },
        athlete: { name: 'Alex Runner', email: 'alex@example.com' },
      },
      bids: [{ amountCents: 5_000, bidder: { email: 'sponsor@example.com' } }],
    };

    describe('when the auction has a winning bid', () => {
      it('maps recipients, amount and race details', async () => {
        prisma.auction.findUnique.mockResolvedValue(auctionRow as never);

        await expect(db.loadNotificationContext(auctionId)).resolves.toEqual({
          auctionId,
          zone: 'LEFT_PEC',
          raceName: 'Hyrox London',
          raceTimezone: 'Europe/London',
          raceDate: auctionRow.raceEntry.raceDate,
          proofDeadlineAt: auctionRow.proofDeadlineAt,
          amountCents: 5_000,
          athlete: { name: 'Alex Runner', email: 'alex@example.com' },
          bidderEmail: 'sponsor@example.com',
        });
      });
    });

    describe('when the auction has no winning bid', () => {
      it('returns null', async () => {
        prisma.auction.findUnique.mockResolvedValue({ ...auctionRow, bids: [] } as never);

        await expect(db.loadNotificationContext(auctionId)).resolves.toBeNull();
      });
    });

    describe('when the auction does not exist', () => {
      it('returns null', async () => {
        prisma.auction.findUnique.mockResolvedValue(null);

        await expect(db.loadNotificationContext(auctionId)).resolves.toBeNull();
      });
    });
  });
});

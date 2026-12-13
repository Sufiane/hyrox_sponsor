import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { athleteId, type AuctionId, type BidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { recordStrike } from '../../../trust/strike-recorder.db';
import { ExpireProofsUsecaseDb } from './expire-proofs.usecase.db';

vi.mock('../../../trust/strike-recorder.db', () => ({ recordStrike: vi.fn() }));

const now = new Date('2026-11-09T06:00:00Z');
const staleBefore = new Date('2026-11-09T05:55:00Z');
const deadline = new Date('2026-11-09T05:00:00Z');
const remindBefore = new Date('2026-11-09T18:00:00Z');
const targetId = 'auction-1' as AuctionId;
const targetAthleteId = athleteId('athlete-1');
const lease = { OR: [{ expiryClaimedAt: null }, { expiryClaimedAt: { lte: staleBefore } }] };
const proofMissing = { OR: [{ sponsorshipProof: { is: null } }, { sponsorshipProof: { reviewStatus: 'REJECTED' } }] };
const expireSelect = {
  id: true,
  expiryAttempts: true,
  proofDeadlineAt: true,
  zone: true,
  raceEntry: {
    select: {
      race: { select: { name: true } },
      athlete: { select: { id: true, name: true, email: true } },
    },
  },
  bids: {
    where: { status: 'WON' },
    orderBy: { id: 'asc' },
    take: 1,
    select: {
      id: true,
      amountCents: true,
      bidder: { select: { id: true, email: true } },
      escrowTransactions: {
        where: { type: 'CAPTURED' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 1,
        select: { stripePaymentIntentId: true, amountCents: true },
      },
    },
  },
};
const remindSelect = {
  id: true,
  zone: true,
  proofDeadlineAt: true,
  raceEntry: {
    select: {
      race: { select: { name: true } },
      athlete: { select: { id: true, name: true, email: true } },
    },
  },
};

function expireRow(bids: object[]): object {
  return {
    id: 'auction-1',
    expiryAttempts: 1,
    proofDeadlineAt: deadline,
    zone: 'LEFT_PEC',
    raceEntry: {
      race: { name: 'Race 1' },
      athlete: { id: 'athlete-1', name: 'Athlete 1', email: 'Athlete-1@Example.com' },
    },
    bids,
  };
}

function wonBidRow(escrows: object[], bidder: object = { id: 'bidder-1', email: 'Bidder-1@Example.com' }): object {
  return { id: 'bid-1', amountCents: 10_000, bidder, escrowTransactions: escrows };
}

function remindRow(): object {
  return {
    id: 'auction-1',
    zone: 'LEFT_PEC',
    proofDeadlineAt: new Date('2026-11-09T17:00:00Z'),
    raceEntry: {
      race: { name: 'Race 1' },
      athlete: { id: 'athlete-1', name: 'Athlete 1', email: 'Athlete-1@Example.com' },
    },
  };
}

describe('ExpireProofsUsecaseDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let tx: DeepMockProxy<PrismaService>;
  let db: ExpireProofsUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    tx = mockDeep<PrismaService>();
    prisma.$transaction.mockImplementation(((callback: (client: unknown) => unknown) => callback(tx)) as never);
    db = new ExpireProofsUsecaseDb(prisma);
  });

  describe('findExpirable', () => {
    beforeEach(() => {
      prisma.auction.findMany.mockResolvedValue([
        expireRow([wonBidRow([{ stripePaymentIntentId: 'pi_1', amountCents: 10_000 }])]),
      ] as never);
    });

    it('selects awaiting-proof auctions past the deadline with a free lease', async () => {
      await db.findExpirable(now, staleBefore, null, 100);

      expect(prisma.auction.findMany).toHaveBeenCalledWith({
        where: {
          outcome: 'AWAITING_PROOF',
          proofDeadlineAt: { lte: now },
          AND: [lease, proofMissing],
        },
        select: expireSelect,
        orderBy: { id: 'asc' },
        take: 100,
      });
    });

    it('returns branded targets with the captured escrow and bidder from the won bid', async () => {
      await expect(db.findExpirable(now, staleBefore, null, 100)).resolves.toEqual([
        {
          auctionId: 'auction-1',
          attempt: 1,
          zone: 'LEFT_PEC',
          raceName: 'Race 1',
          proofDeadlineAt: deadline,
          athlete: { athleteId: targetAthleteId, name: 'Athlete 1', email: 'athlete-1@example.com' },
          bidder: { bidderId: 'bidder-1', email: 'bidder-1@example.com' },
          wonBid: { bidId: 'bid-1', amountCents: 10_000 },
          captured: { paymentIntentId: 'pi_1', amountCents: 10_000 },
        },
      ]);
    });

    describe('when paging after an id', () => {
      it('selects ids strictly after it', async () => {
        await db.findExpirable(now, staleBefore, 'auction-0' as AuctionId, 100);

        expect(prisma.auction.findMany).toHaveBeenCalledWith({
          where: {
            outcome: 'AWAITING_PROOF',
            proofDeadlineAt: { lte: now },
            AND: [lease, proofMissing],
            id: { gt: 'auction-0' },
          },
          select: expireSelect,
          orderBy: { id: 'asc' },
          take: 100,
        });
      });
    });

    describe('when no bid won', () => {
      beforeEach(() => {
        prisma.auction.findMany.mockResolvedValue([expireRow([])] as never);
      });

      it('returns null won bid, bidder and captured', async () => {
        await expect(db.findExpirable(now, staleBefore, null, 100)).resolves.toMatchObject([
          { wonBid: null, bidder: null, captured: null },
        ]);
      });
    });

    describe('when the won bid is missing its bidder row', () => {
      beforeEach(() => {
        prisma.auction.findMany.mockResolvedValue([expireRow([wonBidRow([], null as never)])] as never);
      });

      it('returns a null bidder with the won bid', async () => {
        await expect(db.findExpirable(now, staleBefore, null, 100)).resolves.toMatchObject([
          { bidder: null, wonBid: { bidId: 'bid-1', amountCents: 10_000 }, captured: null },
        ]);
      });
    });
  });

  describe('loadExpireTarget', () => {
    describe('when the auction is gone', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue(null);
      });

      it('returns null', async () => {
        await expect(db.loadExpireTarget(targetId)).resolves.toBeNull();
      });
    });

    describe('when the auction is found', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue(
          expireRow([wonBidRow([{ stripePaymentIntentId: 'pi_1', amountCents: 10_000 }])]) as never,
        );
      });

      it('reads and brands the target', async () => {
        await expect(db.loadExpireTarget(targetId)).resolves.toMatchObject({
          auctionId: 'auction-1',
          attempt: 1,
          athlete: { athleteId: targetAthleteId },
          bidder: { bidderId: 'bidder-1', email: 'bidder-1@example.com' },
          captured: { paymentIntentId: 'pi_1', amountCents: 10_000 },
        });

        expect(prisma.auction.findUnique).toHaveBeenCalledWith({
          where: { id: targetId },
          select: expireSelect,
        });
      });
    });
  });

  describe('findRemindable', () => {
    beforeEach(() => {
      prisma.auction.findMany.mockResolvedValue([remindRow()] as never);
    });

    it('selects awaiting-proof auctions in the reminder window without a sent reminder', async () => {
      await db.findRemindable(now, remindBefore, null, 100);

      expect(prisma.auction.findMany).toHaveBeenCalledWith({
        where: {
          outcome: 'AWAITING_PROOF',
          proofDeadlineAt: { gt: now, lte: remindBefore },
          proofReminderSentAt: null,
          ...proofMissing,
        },
        select: remindSelect,
        orderBy: { id: 'asc' },
        take: 100,
      });
    });

    it('returns branded remind targets', async () => {
      await expect(db.findRemindable(now, remindBefore, null, 100)).resolves.toEqual([
        {
          auctionId: 'auction-1',
          zone: 'LEFT_PEC',
          raceName: 'Race 1',
          proofDeadlineAt: new Date('2026-11-09T17:00:00Z'),
          athlete: { athleteId: targetAthleteId, name: 'Athlete 1', email: 'athlete-1@example.com' },
        },
      ]);
    });

    describe('when paging after an id', () => {
      it('selects ids strictly after it', async () => {
        await db.findRemindable(now, remindBefore, 'auction-0' as AuctionId, 100);

        expect(prisma.auction.findMany).toHaveBeenCalledWith({
          where: {
            outcome: 'AWAITING_PROOF',
            proofDeadlineAt: { gt: now, lte: remindBefore },
            proofReminderSentAt: null,
            ...proofMissing,
            id: { gt: 'auction-0' },
          },
          select: remindSelect,
          orderBy: { id: 'asc' },
          take: 100,
        });
      });
    });

    describe('when the auction has no proof', () => {
      it('still returns the remind target', async () => {
        await expect(db.findRemindable(now, remindBefore, null, 100)).resolves.toMatchObject([
          { auctionId: 'auction-1' },
        ]);
      });
    });
  });

  describe('claim', () => {
    describe('when the lease is free', () => {
      beforeEach(() => {
        prisma.auction.updateMany.mockResolvedValue({ count: 1 });
      });

      it('takes the lease and counts the attempt', async () => {
        await db.claim(targetId, now, staleBefore);

        expect(prisma.auction.updateMany).toHaveBeenCalledWith({
          where: { id: targetId, outcome: 'AWAITING_PROOF', ...lease },
          data: { expiryClaimedAt: now, expiryAttempts: { increment: 1 } },
        });
      });

      it('returns true', async () => {
        await expect(db.claim(targetId, now, staleBefore)).resolves.toBe(true);
      });
    });

    describe('when another instance holds the lease', () => {
      beforeEach(() => {
        prisma.auction.updateMany.mockResolvedValue({ count: 0 });
      });

      it('returns false', async () => {
        await expect(db.claim(targetId, now, staleBefore)).resolves.toBe(false);
      });
    });
  });

  describe('claimReminder', () => {
    describe('when the reminder was not sent yet', () => {
      beforeEach(() => {
        prisma.auction.updateMany.mockResolvedValue({ count: 1 });
      });

      it('marks the reminder sent under the awaiting-proof predicate', async () => {
        await db.claimReminder(targetId, now);

        expect(prisma.auction.updateMany).toHaveBeenCalledWith({
          where: { id: targetId, outcome: 'AWAITING_PROOF', proofReminderSentAt: null },
          data: { proofReminderSentAt: now },
        });
      });

      it('returns true', async () => {
        await expect(db.claimReminder(targetId, now)).resolves.toBe(true);
      });
    });

    describe('when the reminder was already sent', () => {
      beforeEach(() => {
        prisma.auction.updateMany.mockResolvedValue({ count: 0 });
      });

      it('returns false', async () => {
        await expect(db.claimReminder(targetId, now)).resolves.toBe(false);
      });
    });
  });

  describe('markExpired', () => {
    const input = {
      auctionId: targetId,
      refund: { bidId: 'bid-1' as BidId, paymentIntentId: stripePaymentIntentId('pi_1'), amountCents: cents(941) },
      processingFeeCents: cents(59),
      refundCents: cents(941),
      athleteId: targetAthleteId,
      deadlineAt: deadline,
      claimedAt: now,
    };

    beforeEach(() => {
      tx.auction.updateMany.mockResolvedValue({ count: 1 });
      tx.escrowTransaction.createMany.mockResolvedValue({ count: 1 });
      vi.mocked(recordStrike).mockReset();
      vi.mocked(recordStrike).mockResolvedValue({ recorded: true, activeCount: 1, newlyBanned: false, bannedAt: null });
    });

    it('flips the outcome with the processing fee under the lease and deadline predicates', async () => {
      await db.markExpired({ ...input, refund: { ...input.refund } });

      expect(tx.auction.updateMany).toHaveBeenCalledWith({
        where: { id: targetId, outcome: 'AWAITING_PROOF', proofDeadlineAt: deadline, expiryClaimedAt: now },
        data: { outcome: 'FORFEITED_FEE', processingFeeCents: 59, expiryClaimedAt: null },
      });
    });

    it('writes the refunded escrow row with skipDuplicates', async () => {
      await db.markExpired({ ...input, refund: { ...input.refund } });

      expect(tx.escrowTransaction.createMany).toHaveBeenCalledWith({
        data: [{ bidId: 'bid-1', stripePaymentIntentId: 'pi_1', type: 'REFUNDED', amountCents: 941 }],
        skipDuplicates: true,
      });
    });

    it('records the missed-deadline strike through the recorder in the same transaction', async () => {
      await db.markExpired({ ...input, refund: { ...input.refund } });

      expect(recordStrike).toHaveBeenCalledWith(tx, {
        athleteId: targetAthleteId,
        auctionId: targetId,
        reason: 'proof_missed_deadline',
      });
    });

    it('records the strike after the outcome flip and the refund row', async () => {
      await db.markExpired({ ...input, refund: { ...input.refund } });

      const strikeOrder = vi.mocked(recordStrike).mock.invocationCallOrder[0];

      expect(tx.auction.updateMany.mock.invocationCallOrder[0]).toBeLessThan(strikeOrder);
      expect(tx.escrowTransaction.createMany.mock.invocationCallOrder[0]).toBeLessThan(strikeOrder);
    });

    describe('when the strike does not ban the athlete', () => {
      it('returns moved without a new ban', async () => {
        await expect(db.markExpired({ ...input, refund: { ...input.refund } })).resolves.toEqual({
          moved: true,
          ban: null,
        });
      });
    });

    describe('when the strike bans the athlete', () => {
      beforeEach(() => {
        vi.mocked(recordStrike).mockResolvedValue({
          recorded: true,
          activeCount: 3,
          newlyBanned: true,
          bannedAt: new Date('2026-11-09T06:00:01Z'),
        });
      });

      it('returns moved with the new ban', async () => {
        await expect(db.markExpired({ ...input, refund: { ...input.refund } })).resolves.toEqual({
          moved: true,
          ban: { bannedAt: new Date('2026-11-09T06:00:01Z'), activeCount: 3 },
        });
      });
    });

    describe('when the strike was already recorded', () => {
      beforeEach(() => {
        vi.mocked(recordStrike).mockResolvedValue({
          recorded: false,
          activeCount: 1,
          newlyBanned: false,
          bannedAt: null,
        });
      });

      it('still returns moved', async () => {
        await expect(db.markExpired({ ...input, refund: { ...input.refund } })).resolves.toEqual({
          moved: true,
          ban: null,
        });
      });
    });

    describe('when the recorder throws', () => {
      beforeEach(() => {
        vi.mocked(recordStrike).mockRejectedValue(new Error('athlete_not_found'));
      });

      it('rejects so the transaction rolls back', async () => {
        await expect(db.markExpired({ ...input, refund: { ...input.refund } })).rejects.toThrow('athlete_not_found');
      });
    });

    describe('when the refund is null', () => {
      it('skips the escrow row and still commits', async () => {
        await expect(db.markExpired({ ...input, refund: null })).resolves.toMatchObject({ moved: true });

        expect(tx.escrowTransaction.createMany).not.toHaveBeenCalled();
      });
    });

    describe('when the auction already left awaiting proof', () => {
      beforeEach(() => {
        tx.auction.updateMany.mockResolvedValue({ count: 0 });
      });

      it('returns not moved and writes nothing else', async () => {
        await expect(db.markExpired({ ...input, refund: { ...input.refund } })).resolves.toEqual({ moved: false });

        expect(tx.escrowTransaction.createMany).not.toHaveBeenCalled();
        expect(recordStrike).not.toHaveBeenCalled();
      });
    });
  });
});

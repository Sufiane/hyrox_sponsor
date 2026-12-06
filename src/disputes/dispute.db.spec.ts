import { Logger } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { DisputeId } from '../common/ids';
import type { PrismaService } from '../prisma/prisma.service';
import { DisputeDb } from './dispute.db';

const disputeId = 'dispute-1' as DisputeId;

function queueRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: disputeId,
    auctionId: 'auction-1',
    raisedBy: 'bidder-1',
    reason: 'no sponsorship',
    status: 'OPEN',
    createdAt: new Date('2026-12-01T12:00:00Z'),
    auction: {
      zone: 'LEFT_PEC',
      outcome: 'DISPUTED',
      raceEntry: {
        raceDate: new Date('2026-12-20T12:00:00Z'),
        athlete: { id: 'athlete-1', name: 'Jamie' },
        race: { name: 'Hyrox Chicago' },
      },
      bids: [{ amountCents: 15_000 }],
    },
    ...overrides,
  };
}

function detailRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: disputeId,
    auctionId: 'auction-1',
    raisedBy: 'bidder-1',
    reason: 'no sponsorship',
    status: 'OPEN',
    resolutionNotes: null,
    createdAt: new Date('2026-12-01T12:00:00Z'),
    resolvedAt: null,
    auction: {
      id: 'auction-1',
      zone: 'LEFT_PEC',
      outcome: 'DISPUTED',
      status: 'CLOSED',
      proofDeadlineAt: new Date('2026-12-10T12:00:00Z'),
      raceEntry: {
        raceDate: new Date('2026-12-20T12:00:00Z'),
        athlete: { id: 'athlete-1', name: 'Jamie' },
        race: { name: 'Hyrox Chicago', date: new Date('2027-01-01T12:00:00Z') },
      },
      bids: [
        {
          id: 'bid-1',
          amountCents: 15_000,
          bidder: { id: 'bidder-1', email: 'bidder@example.com' },
          escrowTransactions: [{ stripePaymentIntentId: 'pi_123', amountCents: 15_000 }],
        },
      ],
      sponsorshipProof: null,
    },
    ...overrides,
  };
}

describe('DisputeDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: DisputeDb;
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    prisma = mockDeep<PrismaService>();
    db = new DisputeDb(prisma);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('listAwaitingArbitration', () => {
    describe('when open disputes exist', () => {
      it('queries open and arbitrating disputes oldest first', async () => {
        prisma.dispute.findMany.mockResolvedValue([queueRow()] as never);

        await db.listAwaitingArbitration(50);

        expect(prisma.dispute.findMany).toHaveBeenCalledWith(
          expect.objectContaining({
            where: {
              status: { in: ['OPEN', 'ARBITRATION'] },
              auction: { bids: { some: { status: 'WON' } } },
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take: 50,
          }),
        );
      });

      it('maps the queue record with branded ids', async () => {
        prisma.dispute.findMany.mockResolvedValue([queueRow()] as never);

        await expect(db.listAwaitingArbitration(50)).resolves.toEqual([
          {
            disputeId,
            auctionId: 'auction-1',
            raisedByBidderId: 'bidder-1',
            reason: 'no sponsorship',
            status: 'OPEN',
            createdAt: new Date('2026-12-01T12:00:00Z'),
            athleteId: 'athlete-1',
            athleteName: 'Jamie',
            raceName: 'Hyrox Chicago',
            raceDate: new Date('2026-12-20T12:00:00Z'),
            zone: 'LEFT_PEC',
            outcome: 'DISPUTED',
            wonBidAmountCents: 15_000,
          },
        ]);
      });
    });

    describe('when a dispute has no won bid', () => {
      it('drops the row and warns with the ids', async () => {
        const row = queueRow();
        (row.auction as Record<string, unknown>).bids = [];
        prisma.dispute.findMany.mockResolvedValue([row] as never);

        await expect(db.listAwaitingArbitration(50)).resolves.toEqual([]);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('dispute-1'));
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('auction-1'));
      });
    });
  });

  describe('countAwaitingArbitration', () => {
    it('counts with the same filter as the list so the total matches the rows', async () => {
      prisma.dispute.count.mockResolvedValue(7);

      await expect(db.countAwaitingArbitration()).resolves.toBe(7);
      expect(prisma.dispute.count).toHaveBeenCalledWith({
        where: {
          status: { in: ['OPEN', 'ARBITRATION'] },
          auction: { bids: { some: { status: 'WON' } } },
        },
      });
    });
  });

  describe('findDetail', () => {
    describe('when the dispute is missing', () => {
      it('returns null', async () => {
        prisma.dispute.findUnique.mockResolvedValue(null);

        await expect(db.findDetail(disputeId)).resolves.toBeNull();
      });
    });

    describe('when the auction has no proof', () => {
      it('returns a null proof with the escrow', async () => {
        prisma.dispute.findUnique.mockResolvedValue(detailRow() as never);

        const found = await db.findDetail(disputeId);

        expect(found?.proof).toBeNull();
        expect(found?.escrow).toEqual({ stripePaymentIntentId: 'pi_123', capturedAmountCents: 15_000 });
        expect(found?.bidder).toEqual({ id: 'bidder-1', email: 'bidder@example.com' });
        expect(found?.wonBid).toEqual({ id: 'bid-1', amountCents: 15_000 });
        expect(found?.athlete).toEqual({ id: 'athlete-1', name: 'Jamie' });
        expect(found?.auction).toMatchObject({ outcome: 'DISPUTED', status: 'CLOSED', wonBidAmountCents: 15_000 });
      });

      it('reads the race date from the race entry, matching the queue', async () => {
        prisma.dispute.findUnique.mockResolvedValue(detailRow() as never);

        const found = await db.findDetail(disputeId);

        expect(found?.race).toEqual({ name: 'Hyrox Chicago', raceDate: new Date('2026-12-20T12:00:00Z') });
      });
    });

    describe('when the dispute is a resolved tombstone', () => {
      it.each(['RESOLVED_REFUND', 'RESOLVED_UPHELD'] as const)('returns the detail for %s', async (status) => {
        prisma.dispute.findUnique.mockResolvedValue(detailRow({ status }) as never);

        const found = await db.findDetail(disputeId);

        expect(found?.dispute.status).toBe(status);
      });
    });

    describe('when the auction has an approved proof', () => {
      it('returns the proof summary', async () => {
        const row = detailRow() as Record<string, unknown>;
        const auction = row.auction as Record<string, unknown>;
        auction.sponsorshipProof = {
          mediaKey: 'sponsorship-proofs/auction1/0b8f6f3e-6a8c-4a6e-9a43-2f3b1d0b9c11.jpg',
          mediaKind: 'PHOTO',
          contentType: 'image/jpeg',
          reviewStatus: 'APPROVED',
          submittedAt: new Date('2026-12-02T12:00:00Z'),
          reviewedBy: 'staff-1',
          reviewedAt: new Date('2026-12-03T12:00:00Z'),
        };
        prisma.dispute.findUnique.mockResolvedValue(row as never);

        const found = await db.findDetail(disputeId);

        expect(found?.proof).toMatchObject({
          reviewStatus: 'APPROVED',
          reviewedBy: 'staff-1',
          contentType: 'image/jpeg',
        });
      });
    });
  });

  describe('claim', () => {
    describe('when the dispute is open', () => {
      it('flips it to ARBITRATION and returns true', async () => {
        prisma.dispute.updateMany.mockResolvedValue({ count: 1 });

        await expect(db.claim(disputeId)).resolves.toBe(true);
        expect(prisma.dispute.updateMany).toHaveBeenCalledWith({
          where: { id: disputeId, status: 'OPEN' },
          data: { status: 'ARBITRATION' },
        });
      });
    });

    describe('when the dispute is not open', () => {
      it('returns false', async () => {
        prisma.dispute.updateMany.mockResolvedValue({ count: 0 });

        await expect(db.claim(disputeId)).resolves.toBe(false);
      });
    });
  });
});

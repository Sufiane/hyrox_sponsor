import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { AuctionId, StaffId } from '../../../common/ids';
import type { SponsorshipProofKey } from '../../../common/sponsorship-proof-key';
import type { PrismaService } from '../../../prisma/prisma.service';
import { ReviewProofUsecaseDb } from './review-proof.usecase.db';

const key = 'sponsorship-proofs/auction1/0b8f6f3e-6a8c-4a6e-9a43-2f3b1d0b9c11.jpg' as SponsorshipProofKey;
const at = new Date('2026-10-03T12:00:00Z');
const auctionId = 'auction1' as AuctionId;
const reviewerId = 'staff-1' as StaffId;

describe('ReviewProofUsecaseDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: ReviewProofUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new ReviewProofUsecaseDb(prisma);
  });

  describe('approve', () => {
    const input = { auctionId, reviewedMediaKey: key, reviewerId, at };

    beforeEach(() => {
      prisma.$transaction.mockImplementation((callback: unknown) =>
        (callback as (tx: unknown) => Promise<unknown>)(prisma),
      );
    });

    describe('when both rows match', () => {
      beforeEach(() => {
        prisma.sponsorshipProof.updateMany.mockResolvedValue({ count: 1 });
        prisma.auction.updateMany.mockResolvedValue({ count: 1 });
      });

      it('returns true', async () => {
        await expect(db.approve(input)).resolves.toBe(true);
      });

      it('approves the pending proof of an awaiting auction', async () => {
        await db.approve(input);

        expect(prisma.sponsorshipProof.updateMany).toHaveBeenCalledWith({
          where: { auctionId, reviewStatus: 'PENDING', mediaKey: key, auction: { outcome: 'AWAITING_PROOF' } },
          data: { reviewStatus: 'APPROVED', reviewedBy: reviewerId, reviewedAt: at, rejectionReason: null },
        });
      });

      it('moves the auction to PROOF_APPROVED', async () => {
        await db.approve(input);

        expect(prisma.auction.updateMany).toHaveBeenCalledWith({
          where: { id: auctionId, outcome: 'AWAITING_PROOF' },
          data: { outcome: 'PROOF_APPROVED' },
        });
      });
    });

    describe('when the proof update matches nothing', () => {
      beforeEach(() => {
        prisma.sponsorshipProof.updateMany.mockResolvedValue({ count: 0 });
      });

      it('returns false without touching the auction', async () => {
        await expect(db.approve(input)).resolves.toBe(false);
        expect(prisma.auction.updateMany).not.toHaveBeenCalled();
      });
    });

    describe('when the auction update matches nothing', () => {
      beforeEach(() => {
        prisma.sponsorshipProof.updateMany.mockResolvedValue({ count: 1 });
        prisma.auction.updateMany.mockResolvedValue({ count: 0 });
      });

      it('returns false so the transaction rolls back', async () => {
        await expect(db.approve(input)).resolves.toBe(false);
      });
    });

    describe('when the transaction fails', () => {
      it('rethrows the error', async () => {
        prisma.$transaction.mockRejectedValue(new Error('db down'));

        await expect(db.approve(input)).rejects.toThrow('db down');
      });
    });
  });

  describe('reject', () => {
    it('rejects the pending proof of an awaiting auction and returns the count', async () => {
      prisma.sponsorshipProof.updateMany.mockResolvedValue({ count: 1 });

      const count = await db.reject({ auctionId, reviewedMediaKey: key, reviewerId, reason: 'blurry', at });

      expect(count).toBe(1);
      expect(prisma.sponsorshipProof.updateMany).toHaveBeenCalledWith({
        where: { auctionId, reviewStatus: 'PENDING', mediaKey: key, auction: { outcome: 'AWAITING_PROOF' } },
        data: { reviewStatus: 'REJECTED', reviewedBy: reviewerId, reviewedAt: at, rejectionReason: 'blurry' },
      });
    });
  });

  describe('findState', () => {
    describe('when the auction does not exist', () => {
      it('returns null', async () => {
        prisma.auction.findUnique.mockResolvedValue(null);

        await expect(db.findState(auctionId)).resolves.toBeNull();
      });
    });

    describe('when the auction has no proof', () => {
      it('returns a null proof', async () => {
        prisma.auction.findUnique.mockResolvedValue({ outcome: 'AWAITING_PROOF', sponsorshipProof: null } as never);

        await expect(db.findState(auctionId)).resolves.toEqual({ outcome: 'AWAITING_PROOF', proof: null });
      });
    });

    describe('when the auction has a proof', () => {
      it('returns the status and a validated media key', async () => {
        prisma.auction.findUnique.mockResolvedValue({
          outcome: 'PROOF_APPROVED',
          sponsorshipProof: { reviewStatus: 'APPROVED', mediaKey: key },
        } as never);

        await expect(db.findState(auctionId)).resolves.toEqual({
          outcome: 'PROOF_APPROVED',
          proof: { status: 'APPROVED', mediaKey: key },
        });
      });
    });
  });
});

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
    const input = { auctionId, reviewedMediaKey: key, reviewerId, reason: 'blurry', at };

    beforeEach(() => {
      prisma.$transaction.mockImplementation((callback: unknown) =>
        (callback as (tx: unknown) => Promise<unknown>)(prisma),
      );
    });

    describe('when reviewedAt plus 24 hours is later than the deadline', () => {
      const current = new Date('2026-10-01T12:00:00Z');
      const extended = new Date('2026-10-04T12:00:00Z');

      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue({ proofDeadlineAt: current } as never);
        prisma.sponsorshipProof.updateMany.mockResolvedValue({ count: 1 });
        prisma.auction.updateMany.mockResolvedValue({ count: 1 });
      });

      it('returns the proof count', async () => {
        await expect(db.reject(input)).resolves.toBe(1);
      });

      it('rejects the pending proof of an awaiting auction', async () => {
        await db.reject(input);

        expect(prisma.sponsorshipProof.updateMany).toHaveBeenCalledWith({
          where: { auctionId, reviewStatus: 'PENDING', mediaKey: key, auction: { outcome: 'AWAITING_PROOF' } },
          data: { reviewStatus: 'REJECTED', reviewedBy: reviewerId, reviewedAt: at, rejectionReason: 'blurry' },
        });
      });

      it('extends the deadline to reviewedAt plus 24 hours', async () => {
        await db.reject(input);

        expect(prisma.auction.updateMany).toHaveBeenCalledWith({
          where: { id: auctionId, outcome: 'AWAITING_PROOF' },
          data: { proofDeadlineAt: extended },
        });
      });
    });

    describe('when the deadline is already later', () => {
      const current = new Date('2026-10-05T12:00:00Z');

      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue({ proofDeadlineAt: current } as never);
        prisma.sponsorshipProof.updateMany.mockResolvedValue({ count: 1 });
        prisma.auction.updateMany.mockResolvedValue({ count: 1 });
      });

      it('keeps the current deadline', async () => {
        await db.reject(input);

        expect(prisma.auction.updateMany).toHaveBeenCalledWith({
          where: { id: auctionId, outcome: 'AWAITING_PROOF' },
          data: { proofDeadlineAt: current },
        });
      });
    });

    describe('when the proof update matches nothing', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue({ proofDeadlineAt: at } as never);
        prisma.sponsorshipProof.updateMany.mockResolvedValue({ count: 0 });
      });

      it('returns zero without touching the auction', async () => {
        await expect(db.reject(input)).resolves.toBe(0);
        expect(prisma.auction.updateMany).not.toHaveBeenCalled();
      });
    });

    describe('when the auction update matches nothing', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue({ proofDeadlineAt: at } as never);
        prisma.sponsorshipProof.updateMany.mockResolvedValue({ count: 1 });
        prisma.auction.updateMany.mockResolvedValue({ count: 0 });
      });

      it('returns zero so the transaction rolls back', async () => {
        await expect(db.reject(input)).resolves.toBe(0);
      });
    });

    describe('when the auction has no proof deadline', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue({ proofDeadlineAt: null } as never);
        prisma.sponsorshipProof.updateMany.mockResolvedValue({ count: 1 });
      });

      it('still rejects the proof and leaves the deadline untouched', async () => {
        await expect(db.reject(input)).resolves.toBe(1);
        expect(prisma.auction.updateMany).not.toHaveBeenCalled();
      });
    });

    describe('when the transaction fails', () => {
      it('rethrows the error', async () => {
        prisma.$transaction.mockRejectedValue(new Error('db down'));

        await expect(db.reject(input)).rejects.toThrow('db down');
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

  describe('findNotifyContext', () => {
    describe('when the auction does not exist', () => {
      it('returns null', async () => {
        prisma.auction.findUnique.mockResolvedValue(null);

        await expect(db.findNotifyContext(auctionId)).resolves.toBeNull();
      });
    });

    describe('when the auction has a leading bidder', () => {
      const row = {
        zone: 'LEFT_PEC',
        proofDeadlineAt: at,
        raceEntry: {
          race: { name: 'Hyrox London', timezone: 'Europe/London' },
          athlete: { name: 'Alex Runner', email: ' Alex@Example.com ' },
        },
        currentLeadingBid: { bidder: { email: ' Bidder@Example.com ' } },
      };

      it('selects the race, athlete and leading bidder', async () => {
        prisma.auction.findUnique.mockResolvedValue(row as never);

        await db.findNotifyContext(auctionId);

        expect(prisma.auction.findUnique).toHaveBeenCalledWith({
          where: { id: auctionId },
          select: {
            zone: true,
            proofDeadlineAt: true,
            raceEntry: {
              select: {
                race: { select: { name: true, timezone: true } },
                athlete: { select: { name: true, email: true } },
              },
            },
            currentLeadingBid: { select: { bidder: { select: { email: true } } } },
          },
        });
      });

      it('returns normalized emails', async () => {
        prisma.auction.findUnique.mockResolvedValue(row as never);

        await expect(db.findNotifyContext(auctionId)).resolves.toEqual({
          zone: 'LEFT_PEC',
          raceName: 'Hyrox London',
          raceTimezone: 'Europe/London',
          proofDeadlineAt: at,
          athleteName: 'Alex Runner',
          athleteEmail: 'alex@example.com',
          bidderEmail: 'bidder@example.com',
        });
      });
    });

    describe('when there is no leading bid', () => {
      it('returns a null bidder email', async () => {
        prisma.auction.findUnique.mockResolvedValue({
          zone: 'LEFT_PEC',
          proofDeadlineAt: null,
          raceEntry: {
            race: { name: 'Hyrox London', timezone: 'Europe/London' },
            athlete: { name: 'Alex Runner', email: 'alex@example.com' },
          },
          currentLeadingBid: null,
        } as never);

        await expect(db.findNotifyContext(auctionId)).resolves.toMatchObject({ bidderEmail: null });
      });
    });
  });
});

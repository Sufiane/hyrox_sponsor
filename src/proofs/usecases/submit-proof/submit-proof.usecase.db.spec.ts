import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { AuctionId, SponsorshipProofId } from '../../../common/ids';
import type { SponsorshipProofKey } from '../../../common/sponsorship-proof-key';
import type { PrismaService } from '../../../prisma/prisma.service';
import { SubmitProofUsecaseDb } from './submit-proof.usecase.db';

const key = 'sponsorship-proofs/auction1/0b8f6f3e-6a8c-4a6e-9a43-2f3b1d0b9c11.mp4' as SponsorshipProofKey;
const at = new Date('2026-10-03T12:00:00Z');

describe('SubmitProofUsecaseDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: SubmitProofUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new SubmitProofUsecaseDb(prisma);
  });

  describe('findForSubmission', () => {
    describe('when the auction does not exist', () => {
      it('returns null', async () => {
        prisma.auction.findUnique.mockResolvedValue(null);

        await expect(db.findForSubmission('auction1' as AuctionId)).resolves.toBeNull();
      });
    });

    describe('when the auction has no proof yet', () => {
      it('maps the record with a null existing proof', async () => {
        prisma.auction.findUnique.mockResolvedValue({
          outcome: 'AWAITING_PROOF',
          proofDeadlineAt: at,
          raceEntry: { raceDate: at, athleteId: 'athlete1', athlete: { isBanned: false } },
          sponsorshipProof: null,
        } as never);

        await expect(db.findForSubmission('auction1' as AuctionId)).resolves.toEqual({
          auctionId: 'auction1',
          outcome: 'AWAITING_PROOF',
          proofDeadlineAt: at,
          raceDate: at,
          athleteId: 'athlete1',
          athleteIsBanned: false,
          existing: null,
        });
      });
    });

    describe('when the auction has a proof', () => {
      it('maps the existing proof with a validated key', async () => {
        prisma.auction.findUnique.mockResolvedValue({
          outcome: 'AWAITING_PROOF',
          proofDeadlineAt: at,
          raceEntry: { raceDate: at, athleteId: 'athlete1', athlete: { isBanned: true } },
          sponsorshipProof: { id: 'proof1', reviewStatus: 'REJECTED', mediaKey: key, submittedAt: at },
        } as never);

        const record = await db.findForSubmission('auction1' as AuctionId);

        expect(record?.existing).toEqual({ id: 'proof1', status: 'REJECTED', mediaKey: key, submittedAt: at });
        expect(record?.athleteIsBanned).toBe(true);
      });
    });
  });

  describe('createProof', () => {
    const input = {
      auctionId: 'auction1' as AuctionId,
      mediaKey: key,
      mediaKind: 'VIDEO' as const,
      contentType: 'video/mp4',
      sizeBytes: 1_000,
      at,
    };

    describe('when the insert succeeds', () => {
      it('returns true', async () => {
        await expect(db.createProof(input)).resolves.toBe(true);
        expect(prisma.sponsorshipProof.create).toHaveBeenCalledWith({
          data: {
            auctionId: 'auction1',
            mediaKey: key,
            mediaKind: 'VIDEO',
            contentType: 'video/mp4',
            sizeBytes: 1_000,
            submittedAt: at,
          },
        });
      });
    });

    describe('when the unique constraint is violated', () => {
      it('returns false', async () => {
        prisma.sponsorshipProof.create.mockRejectedValue({ code: 'P2002' });

        await expect(db.createProof(input)).resolves.toBe(false);
      });
    });

    describe('when the insert fails otherwise', () => {
      it('rethrows the error', async () => {
        prisma.sponsorshipProof.create.mockRejectedValue(new Error('boom'));

        await expect(db.createProof(input)).rejects.toThrow('boom');
      });
    });
  });

  describe('replaceProof', () => {
    it('is conditional on submittedAt and an open review status and resets review fields', async () => {
      const expectedSubmittedAt = new Date('2026-10-02T10:00:00Z');

      prisma.sponsorshipProof.updateMany.mockResolvedValue({ count: 1 });

      await expect(
        db.replaceProof({
          id: 'proof1' as SponsorshipProofId,
          expectedSubmittedAt,
          mediaKey: key,
          mediaKind: 'VIDEO',
          contentType: 'video/mp4',
          sizeBytes: 1_000,
          at,
        }),
      ).resolves.toBe(1);

      expect(prisma.sponsorshipProof.updateMany).toHaveBeenCalledWith({
        where: { id: 'proof1', submittedAt: expectedSubmittedAt, reviewStatus: { in: ['PENDING', 'REJECTED'] } },
        data: {
          mediaKey: key,
          mediaKind: 'VIDEO',
          contentType: 'video/mp4',
          sizeBytes: 1_000,
          reviewStatus: 'PENDING',
          rejectionReason: null,
          reviewedBy: null,
          reviewedAt: null,
          submittedAt: at,
        },
      });
    });
  });
});

import type { AuctionId, StaffId } from '../../../common/ids';
import { sponsorshipProofKey, type SponsorshipProofKey } from '../../../common/sponsorship-proof-key';
import { createAuction } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { ReviewProofUsecaseDb } from './review-proof.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = await isPostgresReachable(adminUrl);
const reviewerId = 'staff-1' as StaffId;

describe.skipIf(!reachable)('ReviewProofUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let db: ReviewProofUsecaseDb;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    db = new ReviewProofUsecaseDb(database.prisma);
  });

  afterAll(async () => {
    await database?.drop();
  });

  async function pendingProof(outcome: 'AWAITING_PROOF' | 'DISPUTED'): Promise<{
    auctionId: AuctionId;
    mediaKey: SponsorshipProofKey;
  }> {
    const auction = await createAuction(database.prisma, { outcome });
    const mediaKey = sponsorshipProofKey(`sponsorship-proofs/${auction.id}/0b8f6f3e-6a8c-4a6e-9a43-2f3b1d0b9c11.jpg`);

    await database.prisma.sponsorshipProof.create({
      data: { auctionId: auction.id, mediaKey, mediaKind: 'PHOTO', contentType: 'image/jpeg', sizeBytes: 10 },
    });

    return { auctionId: auction.id as AuctionId, mediaKey };
  }

  async function pendingProofWithDeadline(proofDeadlineAt: Date): Promise<{
    auctionId: AuctionId;
    mediaKey: SponsorshipProofKey;
  }> {
    const auction = await createAuction(database.prisma, { outcome: 'AWAITING_PROOF', proofDeadlineAt });
    const mediaKey = sponsorshipProofKey(`sponsorship-proofs/${auction.id}/0b8f6f3e-6a8c-4a6e-9a43-2f3b1d0b9c11.jpg`);

    await database.prisma.sponsorshipProof.create({
      data: { auctionId: auction.id, mediaKey, mediaKind: 'PHOTO', contentType: 'image/jpeg', sizeBytes: 10 },
    });

    return { auctionId: auction.id as AuctionId, mediaKey };
  }

  describe('approve', () => {
    describe('when the proof is pending and the auction awaits proof', () => {
      it('approves the proof and moves the auction to PROOF_APPROVED', async () => {
        const { auctionId, mediaKey } = await pendingProof('AWAITING_PROOF');
        const at = new Date();

        await expect(db.approve({ auctionId, reviewedMediaKey: mediaKey, reviewerId, at })).resolves.toBe(true);

        const proof = await database.prisma.sponsorshipProof.findUniqueOrThrow({ where: { auctionId } });
        const auction = await database.prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

        expect(proof).toMatchObject({ reviewStatus: 'APPROVED', reviewedBy: reviewerId, reviewedAt: at });
        expect(auction.outcome).toBe('PROOF_APPROVED');
      });
    });

    describe('when the auction is DISPUTED', () => {
      it('returns false and leaves the proof pending', async () => {
        const { auctionId, mediaKey } = await pendingProof('DISPUTED');

        await expect(db.approve({ auctionId, reviewedMediaKey: mediaKey, reviewerId, at: new Date() })).resolves.toBe(
          false,
        );

        const proof = await database.prisma.sponsorshipProof.findUniqueOrThrow({ where: { auctionId } });

        expect(proof.reviewStatus).toBe('PENDING');
      });
    });

    describe('when the media key does not match', () => {
      it('returns false and changes nothing', async () => {
        const { auctionId } = await pendingProof('AWAITING_PROOF');
        const wrongKey = sponsorshipProofKey(
          `sponsorship-proofs/${auctionId}/1b8f6f3e-6a8c-4a6e-9a43-2f3b1d0b9c11.jpg`,
        );

        await expect(db.approve({ auctionId, reviewedMediaKey: wrongKey, reviewerId, at: new Date() })).resolves.toBe(
          false,
        );

        const auction = await database.prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

        expect(auction.outcome).toBe('AWAITING_PROOF');
      });
    });

    describe('when two approvals race', () => {
      it('lets exactly one win', async () => {
        const { auctionId, mediaKey } = await pendingProof('AWAITING_PROOF');
        const input = { auctionId, reviewedMediaKey: mediaKey, reviewerId, at: new Date() };

        const results = await Promise.all([db.approve(input), db.approve(input)]);

        expect(results.filter(Boolean)).toHaveLength(1);
      });
    });
  });

  describe('reject', () => {
    describe('when the proof is pending and the auction awaits proof', () => {
      it('rejects the proof and keeps the auction AWAITING_PROOF', async () => {
        const { auctionId, mediaKey } = await pendingProof('AWAITING_PROOF');

        const count = await db.reject({
          auctionId,
          reviewedMediaKey: mediaKey,
          reviewerId,
          reason: 'blurry',
          at: new Date(),
        });

        const proof = await database.prisma.sponsorshipProof.findUniqueOrThrow({ where: { auctionId } });
        const auction = await database.prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

        expect(count).toBe(1);
        expect(proof).toMatchObject({ reviewStatus: 'REJECTED', rejectionReason: 'blurry' });
        expect(auction.outcome).toBe('AWAITING_PROOF');
      });
    });

    describe('when reviewedAt plus 24 hours is later than the deadline', () => {
      it('moves the deadline to reviewedAt plus 24 hours in the same transaction', async () => {
        const reviewedAt = new Date('2026-10-03T12:00:00Z');
        const deadline = new Date('2026-10-01T12:00:00Z');
        const { auctionId, mediaKey } = await pendingProofWithDeadline(deadline);

        await expect(
          db.reject({ auctionId, reviewedMediaKey: mediaKey, reviewerId, reason: 'blurry', at: reviewedAt }),
        ).resolves.toBe(1);

        const proof = await database.prisma.sponsorshipProof.findUniqueOrThrow({ where: { auctionId } });
        const auction = await database.prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

        expect(proof.reviewStatus).toBe('REJECTED');
        expect(auction.proofDeadlineAt?.toISOString()).toBe('2026-10-04T12:00:00.000Z');
      });
    });

    describe('when the deadline is already later', () => {
      it('never shortens the deadline', async () => {
        const reviewedAt = new Date('2026-10-03T12:00:00Z');
        const deadline = new Date('2026-10-10T12:00:00Z');
        const { auctionId, mediaKey } = await pendingProofWithDeadline(deadline);

        await expect(
          db.reject({ auctionId, reviewedMediaKey: mediaKey, reviewerId, reason: 'blurry', at: reviewedAt }),
        ).resolves.toBe(1);

        const auction = await database.prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

        expect(auction.proofDeadlineAt?.toISOString()).toBe('2026-10-10T12:00:00.000Z');
      });
    });

    describe('when the auction is DISPUTED', () => {
      it('matches nothing', async () => {
        const { auctionId, mediaKey } = await pendingProof('DISPUTED');

        await expect(
          db.reject({ auctionId, reviewedMediaKey: mediaKey, reviewerId, reason: 'blurry', at: new Date() }),
        ).resolves.toBe(0);
      });
    });
  });

  describe('findState', () => {
    describe('when the proof exists', () => {
      it('returns the outcome and the branded proof', async () => {
        const { auctionId, mediaKey } = await pendingProof('AWAITING_PROOF');

        await expect(db.findState(auctionId)).resolves.toEqual({
          outcome: 'AWAITING_PROOF',
          proof: { status: 'PENDING', mediaKey },
        });
      });
    });
  });
});

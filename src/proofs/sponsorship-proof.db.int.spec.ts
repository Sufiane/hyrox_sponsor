import { randomUUID } from 'node:crypto';
import type { AthleteId } from '../common/ids';
import { SponsorshipProofDb } from './sponsorship-proof.db';
import { createAuction, createRaceEntry } from '../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  type ThrowawayDatabase,
} from '../testing/throwaway-database';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = await isPostgresReachable(adminUrl);

describe.skipIf(!reachable)('SponsorshipProof (postgres)', () => {
  let database: ThrowawayDatabase;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when a proof is stored with the media columns', () => {
    it('reads them back with a pending status', async () => {
      const auction = await createAuction(database.prisma);

      await database.prisma.sponsorshipProof.create({
        data: {
          auctionId: auction.id,
          mediaKey: 'sponsorship-proofs/abc/123e4567-e89b-12d3-a456-426614174000.mp4',
          mediaKind: 'VIDEO',
          contentType: 'video/mp4',
          sizeBytes: 52_428_800,
        },
      });

      const stored = await database.prisma.sponsorshipProof.findUniqueOrThrow({ where: { auctionId: auction.id } });

      expect(stored).toMatchObject({
        mediaKind: 'VIDEO',
        contentType: 'video/mp4',
        sizeBytes: 52_428_800,
        reviewStatus: 'PENDING',
        rejectionReason: null,
      });
    });
  });

  describe('listOwnAwaiting', () => {
    it('returns only the athlete awaiting auctions', async () => {
      const entry = await createRaceEntry(database.prisma);
      const mine = await createAuction(database.prisma, {
        raceEntryId: entry.id,
        outcome: 'AWAITING_PROOF',
        proofDeadlineAt: new Date(Date.now() + 3_600_000),
      });

      await createAuction(database.prisma, { outcome: 'AWAITING_PROOF', proofDeadlineAt: new Date() });
      await createAuction(database.prisma, { raceEntryId: entry.id, zone: 'RIGHT_PEC', outcome: 'COMPLETED' });

      const items = await new SponsorshipProofDb(database.prisma).listOwnAwaiting(entry.athleteId as AthleteId, 50);

      expect(items.map((item) => item.auctionId)).toEqual([mine.id]);
      expect(items[0].proof).toBeNull();
    });

    describe('when an auction is PROOF_APPROVED', () => {
      it('includes it with the approved proof status and excludes COMPLETED', async () => {
        const entry = await createRaceEntry(database.prisma);
        const approved = await createAuction(database.prisma, {
          raceEntryId: entry.id,
          outcome: 'PROOF_APPROVED',
          proofDeadlineAt: new Date(Date.now() + 3_600_000),
        });
        const completed = await createAuction(database.prisma, {
          raceEntryId: entry.id,
          zone: 'RIGHT_PEC',
          outcome: 'COMPLETED',
          proofDeadlineAt: new Date(Date.now() + 3_600_000),
        });

        await createProof(approved.id, 'APPROVED');
        await createProof(completed.id, 'APPROVED');

        const items = await new SponsorshipProofDb(database.prisma).listOwnAwaiting(entry.athleteId as AthleteId, 50);

        expect(items.map((item) => item.auctionId)).toEqual([approved.id]);
        expect(items[0].proof?.status).toBe('APPROVED');
      });
    });
  });

  describe('listAwaitingReview and countAwaitingReview', () => {
    const SECOND_MS = 1000;
    let db: SponsorshipProofDb;
    let oldest: string;
    let newest: string;
    let beforeCount: number;

    beforeAll(async () => {
      db = new SponsorshipProofDb(database.prisma);
      beforeCount = await db.countAwaitingReview();

      const base = Date.now() - 600 * SECOND_MS;
      const entry = await createRaceEntry(database.prisma, { bibNumber: '4242' });
      const deadline = new Date(Date.now() + 3_600_000);

      newest = (await createAuction(database.prisma, { outcome: 'AWAITING_PROOF', proofDeadlineAt: deadline })).id;
      oldest = (
        await createAuction(database.prisma, {
          raceEntryId: entry.id,
          outcome: 'AWAITING_PROOF',
          proofDeadlineAt: deadline,
        })
      ).id;

      await createProof(oldest, 'PENDING', new Date(base));
      await createProof(newest, 'PENDING', new Date(base + 60 * SECOND_MS));

      const approved = await createAuction(database.prisma, { outcome: 'AWAITING_PROOF', proofDeadlineAt: deadline });
      const rejected = await createAuction(database.prisma, { outcome: 'AWAITING_PROOF', proofDeadlineAt: deadline });
      const done = await createAuction(database.prisma, { outcome: 'COMPLETED', proofDeadlineAt: deadline });

      await createProof(approved.id, 'APPROVED');
      await createProof(rejected.id, 'REJECTED');
      await createProof(done.id, 'PENDING');
    });

    it('lists pending proofs of awaiting auctions oldest first with joined details', async () => {
      const items = await db.listAwaitingReview(1_000);
      const ids = items.map((item) => item.auctionId as string);

      expect(ids.indexOf(oldest)).toBeLessThan(ids.indexOf(newest));
      expect(items.find((item) => item.auctionId === oldest)).toMatchObject({ bibNumber: '4242', mediaKind: 'PHOTO' });
    });

    it('excludes approved, rejected and non-awaiting auctions', async () => {
      const items = await db.listAwaitingReview(1_000);

      expect(items).toHaveLength(beforeCount + 2);
    });

    it('caps the list while the count stays total', async () => {
      const items = await db.listAwaitingReview(1);

      expect(items).toHaveLength(1);
      await expect(db.countAwaitingReview()).resolves.toBe(beforeCount + 2);
    });
  });

  async function createProof(
    auctionId: string,
    reviewStatus: 'PENDING' | 'APPROVED' | 'REJECTED',
    submittedAt: Date = new Date(),
  ): Promise<void> {
    await database.prisma.sponsorshipProof.create({
      data: {
        auctionId,
        mediaKey: `sponsorship-proofs/${auctionId}/${randomUUID()}.jpg`,
        mediaKind: 'PHOTO',
        contentType: 'image/jpeg',
        sizeBytes: 10,
        reviewStatus,
        submittedAt,
      },
    });
  }
});

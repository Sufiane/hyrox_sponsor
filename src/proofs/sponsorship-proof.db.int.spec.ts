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

  describe('findExpirable', () => {
    const past = new Date(Date.now() - 3_600_000);
    const future = new Date(Date.now() + 3_600_000);

    async function awaitingAuction(deadline: Date, status: 'PENDING' | 'REJECTED' | null): Promise<string> {
      const auction = await createAuction(database.prisma, { outcome: 'AWAITING_PROOF', proofDeadlineAt: deadline });

      if (status !== null) {
        await database.prisma.sponsorshipProof.create({
          data: {
            auctionId: auction.id,
            mediaKey: 'sponsorship-proofs/abc/123e4567-e89b-12d3-a456-426614174000.jpg',
            mediaKind: 'PHOTO',
            contentType: 'image/jpeg',
            sizeBytes: 10,
            reviewStatus: status,
          },
        });
      }

      return auction.id;
    }

    it('selects only past-deadline auctions without a proof or with a rejected one', async () => {
      const noProof = await awaitingAuction(past, null);
      const rejected = await awaitingAuction(past, 'REJECTED');
      const pending = await awaitingAuction(past, 'PENDING');
      const notDue = await awaitingAuction(future, null);
      const found = await new SponsorshipProofDb(database.prisma).findExpirable(new Date(), null, 1_000);

      expect(found).toContain(noProof);
      expect(found).toContain(rejected);
      expect(found).not.toContain(pending);
      expect(found).not.toContain(notDue);
    });
  });

  describe('when an auction outcome is set to PROOF_APPROVED', () => {
    it('reads it back and excludes it from findExpirable', async () => {
      const auction = await createAuction(database.prisma, {
        outcome: 'AWAITING_PROOF',
        proofDeadlineAt: new Date(Date.now() - 3_600_000),
      });

      await database.prisma.auction.update({ where: { id: auction.id }, data: { outcome: 'PROOF_APPROVED' } });

      const stored = await database.prisma.auction.findUniqueOrThrow({ where: { id: auction.id } });
      const found = await new SponsorshipProofDb(database.prisma).findExpirable(new Date(), null, 1_000);

      expect(stored.outcome).toBe('PROOF_APPROVED');
      expect(found).not.toContain(auction.id);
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
  });
});

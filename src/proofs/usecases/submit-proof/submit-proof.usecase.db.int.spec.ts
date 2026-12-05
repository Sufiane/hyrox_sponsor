import type { AuctionId, SponsorshipProofId } from '../../../common/ids';
import { sponsorshipProofKey } from '../../../common/sponsorship-proof-key';
import { createAuction } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { SubmitProofUsecaseDb } from './submit-proof.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = await isPostgresReachable(adminUrl);

function keyFor(auctionId: string, uuid: string): ReturnType<typeof sponsorshipProofKey> {
  return sponsorshipProofKey(`sponsorship-proofs/${auctionId}/${uuid}.jpg`);
}

describe.skipIf(!reachable)('SubmitProofUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let db: SubmitProofUsecaseDb;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    db = new SubmitProofUsecaseDb(database.prisma);
  });

  afterAll(async () => {
    await database?.drop();
  });

  function input(auctionId: string, uuid: string): Parameters<SubmitProofUsecaseDb['createProof']>[0] {
    return {
      auctionId: auctionId as AuctionId,
      mediaKey: keyFor(auctionId, uuid),
      mediaKind: 'PHOTO',
      contentType: 'image/jpeg',
      sizeBytes: 100,
      at: new Date(),
    };
  }

  describe('when two proofs are created for the same auction concurrently', () => {
    it('lets exactly one win', async () => {
      const auction = await createAuction(database.prisma, { outcome: 'AWAITING_PROOF' });

      const results = await Promise.all([
        db.createProof(input(auction.id, '11111111-1111-1111-1111-111111111111')),
        db.createProof(input(auction.id, '22222222-2222-2222-2222-222222222222')),
      ]);

      expect(results.filter(Boolean)).toHaveLength(1);
    });
  });

  describe('when replacing with a stale submittedAt', () => {
    it('updates nothing', async () => {
      const auction = await createAuction(database.prisma, { outcome: 'AWAITING_PROOF' });

      await db.createProof(input(auction.id, '11111111-1111-1111-1111-111111111111'));

      const record = await db.findForSubmission(auction.id as AuctionId);
      const count = await db.replaceProof({
        id: record?.existing?.id as SponsorshipProofId,
        expectedSubmittedAt: new Date('2000-01-01T00:00:00Z'),
        mediaKey: keyFor(auction.id, '33333333-3333-3333-3333-333333333333'),
        mediaKind: 'PHOTO',
        contentType: 'image/jpeg',
        sizeBytes: 100,
        at: new Date(),
      });

      expect(count).toBe(0);
    });
  });

  describe('when replacing a rejected proof with the current submittedAt', () => {
    it('resets it to pending', async () => {
      const auction = await createAuction(database.prisma, { outcome: 'AWAITING_PROOF' });

      await db.createProof(input(auction.id, '11111111-1111-1111-1111-111111111111'));
      await database.prisma.sponsorshipProof.update({
        where: { auctionId: auction.id },
        data: { reviewStatus: 'REJECTED', rejectionReason: 'blurry' },
      });

      const record = await db.findForSubmission(auction.id as AuctionId);
      const count = await db.replaceProof({
        id: record?.existing?.id as SponsorshipProofId,
        expectedSubmittedAt: record?.existing?.submittedAt as Date,
        mediaKey: keyFor(auction.id, '33333333-3333-3333-3333-333333333333'),
        mediaKind: 'PHOTO',
        contentType: 'image/jpeg',
        sizeBytes: 100,
        at: new Date(),
      });
      const stored = await database.prisma.sponsorshipProof.findUniqueOrThrow({ where: { auctionId: auction.id } });

      expect(count).toBe(1);
      expect(stored).toMatchObject({ reviewStatus: 'PENDING', rejectionReason: null });
    });
  });

  describe('when replacing an approved proof', () => {
    it('updates nothing', async () => {
      const auction = await createAuction(database.prisma, { outcome: 'AWAITING_PROOF' });

      await db.createProof(input(auction.id, '11111111-1111-1111-1111-111111111111'));
      await database.prisma.sponsorshipProof.update({
        where: { auctionId: auction.id },
        data: { reviewStatus: 'APPROVED' },
      });

      const record = await db.findForSubmission(auction.id as AuctionId);
      const count = await db.replaceProof({
        id: record?.existing?.id as SponsorshipProofId,
        expectedSubmittedAt: record?.existing?.submittedAt as Date,
        mediaKey: keyFor(auction.id, '33333333-3333-3333-3333-333333333333'),
        mediaKind: 'PHOTO',
        contentType: 'image/jpeg',
        sizeBytes: 100,
        at: new Date(),
      });

      expect(count).toBe(0);
    });
  });
});

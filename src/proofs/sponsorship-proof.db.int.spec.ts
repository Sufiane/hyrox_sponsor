import { createAuction } from '../testing/fixture-utilities';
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
});

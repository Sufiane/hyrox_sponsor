import type { PrismaService } from '../../../prisma/prisma.service';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import type { AuctionId } from '../../../common/ids';
import { createAuction } from '../../../testing/fixture-utilities';
import { CloseAuctionsUsecaseDb } from './close-auctions.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const ONE_MINUTE_MILLIS = 60_000;

describe.skipIf(!reachable)('CloseAuctionsUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: CloseAuctionsUsecaseDb;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new CloseAuctionsUsecaseDb(prisma);
  });

  beforeEach(async () => {
    await prisma.auction.deleteMany();
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when the cursor auction was closed after the first page', () => {
    it('still returns the next due auction', async () => {
      const now = new Date();
      const closeAt = new Date(now.getTime() - ONE_MINUTE_MILLIS);
      await createAuction(prisma, { status: 'OPEN', closeAt });
      await createAuction(prisma, { status: 'OPEN', closeAt });
      await createAuction(prisma, { status: 'OPEN', closeAt });
      const everyRow = await db.findDue(now, null, 3);
      const cursor = everyRow[1].auctionId;
      await db.closeAuction(cursor, now);

      const secondPage = await db.findDue(now, cursor, 2);

      expect(secondPage).toHaveLength(1);
      expect(secondPage[0].auctionId).toBe(everyRow[2].auctionId);
    });
  });
});

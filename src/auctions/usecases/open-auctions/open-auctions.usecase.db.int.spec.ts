import type { PrismaService } from '../../../prisma/prisma.service';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { cents } from '../../../common/money';
import { createAuction } from '../../../testing/fixture-utilities';
import { OpenAuctionsUsecaseDb } from './open-auctions.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const ONE_MINUTE_MILLIS = 60_000;

describe.skipIf(!reachable)('OpenAuctionsUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: OpenAuctionsUsecaseDb;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new OpenAuctionsUsecaseDb(prisma);
  });

  beforeEach(async () => {
    await prisma.auction.deleteMany();
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when the cursor auction was opened after the first page', () => {
    it('still returns the next due auction', async () => {
      const now = new Date();
      const scheduled = {
        status: 'SCHEDULED',
        openAt: new Date(now.getTime() - ONE_MINUTE_MILLIS),
        closeAt: new Date(now.getTime() + ONE_MINUTE_MILLIS),
      } as const;
      await createAuction(prisma, scheduled);
      await createAuction(prisma, scheduled);
      await createAuction(prisma, scheduled);
      const everyRow = await db.findDue(now, null, 3);
      const cursor = everyRow[1].auctionId;
      await db.markOpen(cursor, cents(5_000), now);

      const secondPage = await db.findDue(now, cursor, 2);

      expect(secondPage).toHaveLength(1);
      expect(secondPage[0].auctionId).toBe(everyRow[2].auctionId);
    });
  });
});

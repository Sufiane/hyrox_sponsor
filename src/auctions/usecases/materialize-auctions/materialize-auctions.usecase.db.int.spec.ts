import type { PrismaService } from '../../../prisma/prisma.service';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { cents } from '../../../common/money';
import { createRaceEntry } from '../../../testing/fixture-utilities';
import { MaterializeAuctionsUsecaseDb } from './materialize-auctions.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const ONE_DAY_MILLIS = 86_400_000;

describe.skipIf(!reachable)('MaterializeAuctionsUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: MaterializeAuctionsUsecaseDb;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new MaterializeAuctionsUsecaseDb(prisma);
  });

  beforeEach(async () => {
    await prisma.auction.deleteMany();
    await prisma.raceEntry.deleteMany();
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when the cursor entry was given an auction after the first page', () => {
    it('still returns the next candidate', async () => {
      const now = new Date();
      await createRaceEntry(prisma);
      await createRaceEntry(prisma);
      await createRaceEntry(prisma);
      const everyRow = await db.findCandidates(now, null, 3);
      const cursor = everyRow[1].raceEntryId;
      await db.createScheduled([
        {
          raceEntryId: cursor,
          zone: 'LEFT_PEC',
          floorPriceCents: cents(1_000),
          openAt: now,
          closeAt: new Date(now.getTime() + ONE_DAY_MILLIS),
        },
      ]);

      const secondPage = await db.findCandidates(now, cursor, 2);

      expect(secondPage).toHaveLength(1);
      expect(secondPage[0].raceEntryId).toBe(everyRow[2].raceEntryId);
    });
  });
});

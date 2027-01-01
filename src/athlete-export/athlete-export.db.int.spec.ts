import { athleteId, type AthleteId } from '../common/ids';
import type { PrismaService } from '../prisma/prisma.service';
import { createAthlete, createAuction, createBidder, createRace, createRaceEntry } from '../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../testing/throwaway-database';
import { AthleteExportDb } from './athlete-export.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);

describe.skipIf(!reachable)('AthleteExportDb (postgres)', () => {
  const bidderEmail = 'secret-bidder@example.com';
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: AthleteExportDb;
  let id: AthleteId;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new AthleteExportDb(prisma);
  });

  beforeEach(async () => {
    await prisma.dispute.deleteMany();
    await prisma.escrowTransaction.deleteMany();
    await prisma.auction.updateMany({ data: { currentLeadingBidId: null } });
    await prisma.bid.deleteMany();
    await prisma.auction.deleteMany();
    await prisma.raceEntry.deleteMany();
    await prisma.bidder.deleteMany();
    await prisma.zoneFloorPrice.deleteMany();
    await prisma.athlete.deleteMany();
  });

  afterAll(async () => {
    await database?.drop();
  });

  async function seedAthleteWithActivity(): Promise<void> {
    const athlete = await createAthlete(prisma);
    const race = await createRace(prisma);
    const entry = await createRaceEntry(prisma, { athleteId: athlete.id, raceId: race.id, bibNumber: '1234' });
    const auction = await createAuction(prisma, { raceEntryId: entry.id });
    const bidder = await createBidder(prisma, { email: bidderEmail });
    const bid = await prisma.bid.create({ data: { auctionId: auction.id, bidderId: bidder.id, amountCents: 9_000 } });

    await prisma.escrowTransaction.create({
      data: { bidId: bid.id, stripePaymentIntentId: 'pi_1', type: 'AUTHORIZED', amountCents: 9_000 },
    });
    await prisma.dispute.create({ data: { auctionId: auction.id, raisedBy: bidder.id, reason: 'Logo too small' } });
    await prisma.zoneFloorPrice.create({ data: { athleteId: athlete.id, zone: 'LEFT_PEC', floorPriceCents: 2_000 } });
    id = athleteId(athlete.id);
  }

  describe('when the athlete has entries, auctions, bids and a dispute', () => {
    it('returns every section', async () => {
      await seedAthleteWithActivity();

      const record = await db.load(id);

      expect(record?.zoneFloorPrices).toHaveLength(1);
      expect(record?.raceEntries).toHaveLength(1);
      expect(record?.raceEntries[0].auctions[0].bids).toHaveLength(1);
      expect(record?.raceEntries[0].auctions[0].disputes).toHaveLength(1);
    });

    it('carries no bidder email, bidder id or password hash', async () => {
      await seedAthleteWithActivity();
      const bidder = await prisma.bidder.findFirstOrThrow();

      const serialized = JSON.stringify(await db.load(id));

      expect(serialized).not.toContain(bidderEmail);
      expect(serialized).not.toContain(bidder.id);
      expect(serialized).not.toContain('passwordHash');
    });
  });

  describe('when the athlete does not exist', () => {
    it('returns null', async () => {
      await expect(db.load(athleteId('missing'))).resolves.toBeNull();
    });
  });
});

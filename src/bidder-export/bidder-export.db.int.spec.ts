import { bidderId, type BidderId } from '../common/ids';
import type { PrismaService } from '../prisma/prisma.service';
import { createAuction, createBidder, createAthlete, createRaceEntry } from '../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../testing/throwaway-database';
import { BidderExportDb } from './bidder-export.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);

describe.skipIf(!reachable)('BidderExportDb (postgres)', () => {
  const athleteEmail = 'secret-athlete@example.com';
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: BidderExportDb;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new BidderExportDb(prisma);
  });

  beforeEach(async () => {
    await prisma.dispute.deleteMany();
    await prisma.escrowTransaction.deleteMany();
    await prisma.auction.updateMany({ data: { currentLeadingBidId: null } });
    await prisma.bid.deleteMany();
    await prisma.auction.deleteMany();
    await prisma.raceEntry.deleteMany();
    await prisma.bidder.deleteMany();
    await prisma.athlete.deleteMany();
  });

  afterAll(async () => {
    await database?.drop();
  });

  async function seedBidderOnTwoAuctions(): Promise<BidderId> {
    const athlete = await createAthlete(prisma, { email: athleteEmail, name: 'Public Name' });
    const entry = await createRaceEntry(prisma, { athleteId: athlete.id });
    const first = await createAuction(prisma, { raceEntryId: entry.id, zone: 'LEFT_PEC' });
    const second = await createAuction(prisma, { raceEntryId: entry.id, zone: 'RIGHT_PEC' });
    const bidder = await createBidder(prisma, {
      stripeCustomerId: 'cus_secret',
      defaultPaymentMethodId: 'pm_secret',
      cardBrand: 'visa',
      cardLast4: '4242',
    });
    const won = await prisma.bid.create({
      data: { auctionId: first.id, bidderId: bidder.id, amountCents: 9_000, status: 'WON' },
    });

    await prisma.bid.create({ data: { auctionId: second.id, bidderId: bidder.id, amountCents: 4_000 } });
    await prisma.escrowTransaction.createMany({
      data: [
        { bidId: won.id, stripePaymentIntentId: 'pi_1', type: 'AUTHORIZED', amountCents: 9_000 },
        { bidId: won.id, stripePaymentIntentId: 'pi_1', type: 'CAPTURED', amountCents: 9_000 },
      ],
    });
    await prisma.dispute.create({ data: { auctionId: first.id, raisedBy: bidder.id, reason: 'Logo too small' } });

    return bidderId(bidder.id);
  }

  describe('when the bidder has bids on two auctions and an authorized and captured escrow', () => {
    it('returns both bids, both escrow rows and the dispute', async () => {
      const id = await seedBidderOnTwoAuctions();

      const record = await db.load(id);

      expect(record?.bids).toHaveLength(2);
      expect(record?.bids.flatMap((bid) => bid.escrowTransactions)).toHaveLength(2);
      expect(record?.disputes).toHaveLength(1);
    });

    it('exposes the athlete name but not the athlete email or Stripe ids', async () => {
      const id = await seedBidderOnTwoAuctions();

      const serialized = JSON.stringify(await db.load(id));

      expect(serialized).toContain('Public Name');
      expect(serialized).not.toContain(athleteEmail);
      expect(serialized).not.toContain('cus_secret');
      expect(serialized).not.toContain('pm_secret');
      expect(serialized).not.toContain('pi_1');
    });
  });

  describe('when the bidder does not exist', () => {
    it('returns null', async () => {
      await expect(db.load(bidderId('missing'))).resolves.toBeNull();
    });
  });
});

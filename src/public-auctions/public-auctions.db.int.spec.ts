import { athleteId, auctionId, type AthleteId, type AuctionId } from '../common/ids';
import type { PrismaService } from '../prisma/prisma.service';
import { createAthlete, createAuction, createBidder, createRace, createRaceEntry } from '../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../testing/throwaway-database';
import { decodeAuctionCursor, encodeAuctionCursor } from './auction-cursor';
import { dirFor, statusesFor, type AuctionListFilters } from './public-auction-where';
import { PublicAuctionsDb } from './public-auctions.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);

const HOUR_MS = 3_600_000;

const noFilters: AuctionListFilters = {
  raceId: null,
  athleteId: null,
  zone: null,
  statuses: statusesFor(null),
};

describe.skipIf(!reachable)('PublicAuctionsDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: PublicAuctionsDb;
  let athlete: AthleteId;
  let raceEntryId: string;
  let raceId: string;

  async function seedBid(
    auction: string,
    bidderId: string,
    amountCents: number,
    status: 'LEADING' | 'OUTBID' | 'WITHDRAWN' | 'WON' | 'LOST' | 'PAYMENT_FAILED',
    placedAt: Date,
  ): Promise<string> {
    const bid = await prisma.bid.create({ data: { auctionId: auction, bidderId, amountCents, status, placedAt } });

    return bid.id;
  }

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new PublicAuctionsDb(prisma);
  });

  beforeEach(async () => {
    await prisma.auction.updateMany({ data: { currentLeadingBidId: null } });
    await prisma.bid.deleteMany();
    await prisma.auction.deleteMany();
    await prisma.bidder.deleteMany();
    await prisma.raceEntry.deleteMany();
    await prisma.race.deleteMany();
    await prisma.athlete.deleteMany();

    athlete = athleteId((await createAthlete(prisma, { name: 'Sam Kowalski' })).id);
    const race = await createRace(prisma);

    raceId = race.id;
    raceEntryId = (await createRaceEntry(prisma, { athleteId: athlete, raceId })).id;
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('findDetail', () => {
    describe('when the auction is unknown', () => {
      it('returns null', async () => {
        await expect(db.findDetail(auctionId('missing'))).resolves.toBeNull();
      });
    });

    describe('when the entry is not verified', () => {
      it('returns null', async () => {
        const entry = await createRaceEntry(prisma, {
          athleteId: athlete,
          verificationStatus: 'PENDING',
          raceLocalDate: new Date('2026-12-20'),
        });
        const hidden = await createAuction(prisma, { raceEntryId: entry.id });

        await expect(db.findDetail(auctionId(hidden.id))).resolves.toBeNull();
      });
    });

    describe('when the athlete is banned', () => {
      it('returns null', async () => {
        const banned = await createAthlete(prisma, { isBanned: true });
        const entry = await createRaceEntry(prisma, { athleteId: banned.id });
        const hidden = await createAuction(prisma, { raceEntryId: entry.id });

        await expect(db.findDetail(auctionId(hidden.id))).resolves.toBeNull();
      });
    });

    describe('when the auction has bids in every status', () => {
      let id: AuctionId;

      beforeEach(async () => {
        const first = await createBidder(prisma);
        const second = await createBidder(prisma);
        const auction = await createAuction(prisma, { raceEntryId });
        const base = Date.now() - 5 * HOUR_MS;

        id = auctionId(auction.id);
        await seedBid(auction.id, first.id, 2_000, 'OUTBID', new Date(base));
        await seedBid(auction.id, second.id, 2_500, 'WITHDRAWN', new Date(base + HOUR_MS));
        await seedBid(auction.id, second.id, 3_000, 'PAYMENT_FAILED', new Date(base + 2 * HOUR_MS));
        const leader = await seedBid(auction.id, second.id, 3_500, 'LEADING', new Date(base + 3 * HOUR_MS));

        await prisma.auction.update({ where: { id: auction.id }, data: { currentLeadingBidId: leader } });
      });

      it('returns only visible bids oldest first', async () => {
        const record = await db.findDetail(id);

        expect(record?.bids.map((bid) => bid.amountCents)).toEqual([2_000, 3_500]);
      });

      it('returns the leading bid as the standing bid', async () => {
        const record = await db.findDetail(id);

        expect(record?.standingBids.map((bid) => [bid.amountCents, bid.status])).toEqual([[3_500, 'LEADING']]);
      });

      it('carries athlete and race', async () => {
        const record = await db.findDetail(id);

        expect(record?.athlete).toMatchObject({ id: athlete, name: 'Sam Kowalski' });
        expect(record?.race).toMatchObject({ id: raceId, division: 'SINGLE_OPEN_MEN' });
      });
    });

    describe('when a closed auction still points at a stale leading bid', () => {
      it('returns the won bid and not the stale pointer', async () => {
        const stale = await createBidder(prisma);
        const winner = await createBidder(prisma);
        const auction = await createAuction(prisma, { raceEntryId, status: 'CLOSED', outcome: 'AWAITING_PROOF' });
        const failed = await seedBid(auction.id, stale.id, 4_000, 'PAYMENT_FAILED', new Date(Date.now() - 3 * HOUR_MS));

        await seedBid(auction.id, winner.id, 3_000, 'WON', new Date(Date.now() - 4 * HOUR_MS));
        await prisma.auction.update({ where: { id: auction.id }, data: { currentLeadingBidId: failed } });

        const record = await db.findDetail(auctionId(auction.id));

        expect(record?.standingBids.map((bid) => [bid.amountCents, bid.status])).toEqual([[3_000, 'WON']]);
        expect(record?.bids.map((bid) => bid.amountCents)).toEqual([3_000]);
      });
    });
  });

  describe('findPage', () => {
    async function seedAuctions(): Promise<string[]> {
      const base = Date.now();
      const specs = [
        { zone: 'LEFT_PEC', status: 'OPEN', closeAt: new Date(base + 3 * HOUR_MS) },
        { zone: 'RIGHT_PEC', status: 'OPEN', closeAt: new Date(base + HOUR_MS) },
        { zone: 'ASS', status: 'SCHEDULED', closeAt: new Date(base + 2 * HOUR_MS) },
        { zone: 'LEFT_ARM', status: 'CLOSED', closeAt: new Date(base - HOUR_MS) },
        { zone: 'RIGHT_ARM', status: 'CLOSED', closeAt: new Date(base - 2 * HOUR_MS) },
      ] as const;
      const ids: string[] = [];

      for (const spec of specs) {
        ids.push((await createAuction(prisma, { raceEntryId, ...spec })).id);
      }

      return ids;
    }

    function page(
      overrides: Partial<Parameters<PublicAuctionsDb['findPage']>[0]> = {},
    ): ReturnType<PublicAuctionsDb['findPage']> {
      return db.findPage({ filters: noFilters, after: null, dir: dirFor(null), take: 50, ...overrides });
    }

    describe('when no status is given', () => {
      it('lists open and scheduled auctions soonest first', async () => {
        await seedAuctions();

        const rows = await page();

        expect(rows.map((row) => row.zone)).toEqual(['RIGHT_PEC', 'ASS', 'LEFT_PEC']);
      });
    });

    describe('when listing closed auctions', () => {
      it('lists newest first', async () => {
        await seedAuctions();

        const rows = await page({
          filters: { ...noFilters, statuses: statusesFor('closed') },
          dir: dirFor('closed'),
        });

        expect(rows.map((row) => row.zone)).toEqual(['LEFT_ARM', 'RIGHT_ARM']);
      });
    });

    describe('when filtering by race, athlete and zone', () => {
      it('narrows the page', async () => {
        await seedAuctions();
        const otherAthlete = await createAthlete(prisma);
        const otherRace = await createRace(prisma);
        const otherEntry = await createRaceEntry(prisma, { athleteId: otherAthlete.id, raceId: otherRace.id });

        await createAuction(prisma, { raceEntryId: otherEntry.id, zone: 'LEFT_PEC' });

        const byAthlete = await page({ filters: { ...noFilters, athleteId: athlete } });
        const byRace = await page({ filters: { ...noFilters, raceId: otherRace.id as never } });
        const byZone = await page({ filters: { ...noFilters, zone: 'LEFT_PEC' } });

        expect(byAthlete).toHaveLength(3);
        expect(byRace).toHaveLength(1);
        expect(byZone).toHaveLength(2);
      });
    });

    describe('when entries are not public', () => {
      it('hides auctions of unverified entries and banned athletes', async () => {
        await seedAuctions();
        const banned = await createAthlete(prisma, { isBanned: true });
        const bannedEntry = await createRaceEntry(prisma, { athleteId: banned.id });
        const pendingEntry = await createRaceEntry(prisma, {
          athleteId: athlete,
          verificationStatus: 'PENDING',
          raceLocalDate: new Date('2026-12-20'),
        });

        await createAuction(prisma, { raceEntryId: bannedEntry.id });
        await createAuction(prisma, { raceEntryId: pendingEntry.id });

        await expect(page()).resolves.toHaveLength(3);
      });
    });

    describe('when paging with the cursor', () => {
      it('continues without gaps or repeats, in both directions', async () => {
        await seedAuctions();
        const sameClose = new Date(Date.now() + 10 * HOUR_MS);

        await createAuction(prisma, { raceEntryId, zone: 'UPPER_BACK', closeAt: sameClose });
        await createAuction(prisma, { raceEntryId, zone: 'LOWER_BACK', closeAt: sameClose });

        for (const filter of [null, 'closed'] as const) {
          const filters = { ...noFilters, statuses: statusesFor(filter) };
          const dir = dirFor(filter);
          const everything = await page({ filters, dir });
          const seen: string[] = [];
          let after = null;

          for (let i = 0; i < 10; i += 1) {
            const rows = await page({ filters, dir, after, take: 3 });

            seen.push(...rows.slice(0, 2).map((row) => row.id));

            if (rows.length < 3) {
              break;
            }

            after = decodeAuctionCursor(encodeAuctionCursor({ closeAt: rows[1].closeAt, id: rows[1].id }));
          }

          expect(seen).toEqual(everything.map((row) => row.id));
        }
      });
    });

    describe('when an auction has bids', () => {
      it('exposes won and leading bids as standing bids only', async () => {
        const [openId] = await seedAuctions();
        const bidder = await createBidder(prisma);

        await seedBid(openId, bidder.id, 2_000, 'OUTBID', new Date(Date.now() - 3 * HOUR_MS));
        await seedBid(openId, bidder.id, 2_500, 'LEADING', new Date(Date.now() - 2 * HOUR_MS));

        const rows = await page();
        const row = rows.find((item) => item.id === openId);

        expect(row?.standingBids.map((bid) => bid.amountCents)).toEqual([2_500]);
      });
    });
  });

  describe('countVisibleBids', () => {
    it('counts visible bids per auction excluding withdrawn and payment-failed ones', async () => {
      const bidder = await createBidder(prisma);
      const busy = await createAuction(prisma, { raceEntryId, zone: 'LEFT_PEC' });
      const quiet = await createAuction(prisma, { raceEntryId, zone: 'RIGHT_PEC' });
      const base = Date.now() - 5 * HOUR_MS;

      await seedBid(busy.id, bidder.id, 2_000, 'OUTBID', new Date(base));
      await seedBid(busy.id, bidder.id, 2_500, 'WITHDRAWN', new Date(base + HOUR_MS));
      await seedBid(busy.id, bidder.id, 3_000, 'PAYMENT_FAILED', new Date(base + 2 * HOUR_MS));
      await seedBid(busy.id, bidder.id, 3_500, 'LEADING', new Date(base + 3 * HOUR_MS));

      const counts = await db.countVisibleBids([auctionId(busy.id), auctionId(quiet.id)]);

      expect(counts.get(auctionId(busy.id))).toBe(2);
      expect(counts.get(auctionId(quiet.id))).toBeUndefined();
    });
  });
});

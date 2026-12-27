import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { athleteId, auctionId, bidderId, bidId, raceId } from '../common/ids';
import { cents } from '../common/money';
import type { AuctionDetailRecord } from './dto/public-auction-record';
import { PublicAuctionsController } from './public-auctions.controller';
import { ListPublicAuctionsQueryDto } from './dto/list-public-auctions-query.dto';
import { PublicAuctionsDb } from './public-auctions.db';
import { PublicAuctionsService } from './public-auctions.service';

const forbiddenKey =
  /email|password|stripe|card|commission|fee|outcome|proof|dispute|strike|bidderId|bidId|countryPublic|bib|photo|isBanned|raceEntry|currentLeading/i;

const SUMMARY_KEYS = [
  'athlete',
  'bidCount',
  'closeAt',
  'currentBidCents',
  'floorPriceCents',
  'id',
  'minNextBidCents',
  'openAt',
  'race',
  'state',
  'status',
  'zone',
];

function collectKeys(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => collectKeys(item));
  }

  if (value instanceof Date || value === null || typeof value !== 'object') {
    return [];
  }

  return Object.entries(value).flatMap(([key, nested]) => [key, ...collectKeys(nested)]);
}

function detailRecord(): AuctionDetailRecord {
  return {
    id: auctionId('auction-1'),
    zone: 'LEFT_PEC',
    status: 'OPEN',
    outcome: 'PENDING',
    openAt: new Date('2026-11-30T12:00:00Z'),
    closeAt: new Date(Date.now() + 3_600_000),
    floorPriceCents: cents(2_000),
    standingBids: [{ id: bidId('secret-bid-3'), amountCents: cents(3_000), status: 'LEADING' }],
    athlete: { id: athleteId('athlete-1'), name: 'Sam Kowalski', country: null },
    race: {
      id: raceId('race-1'),
      name: 'Hyrox Chicago',
      location: 'Chicago',
      date: new Date('2027-01-01T10:00:00Z'),
      timezone: 'America/Chicago',
      division: 'SINGLE_OPEN_MEN',
    },
    bids: [
      {
        id: bidId('secret-bid-1'),
        bidderId: bidderId('secret-bidder-a'),
        amountCents: cents(2_000),
        placedAt: new Date('2026-12-01T10:00:00Z'),
      },
      {
        id: bidId('secret-bid-2'),
        bidderId: bidderId('secret-bidder-b'),
        amountCents: cents(2_500),
        placedAt: new Date('2026-12-01T10:01:00Z'),
      },
      {
        id: bidId('secret-bid-3'),
        bidderId: bidderId('secret-bidder-a'),
        amountCents: cents(3_000),
        placedAt: new Date('2026-12-01T10:02:00Z'),
      },
    ],
  };
}

describe('public auctions contract', () => {
  let db: DeepMockProxy<PublicAuctionsDb>;
  let controller: PublicAuctionsController;

  beforeEach(() => {
    db = mockDeep<PublicAuctionsDb>();
    controller = new PublicAuctionsController(new PublicAuctionsService(db));
    db.findDetail.mockResolvedValue(detailRecord());
  });

  describe('when serving the detail', () => {
    it('exposes exactly the public keys at every level', async () => {
      const body = await controller.get({ auctionId: auctionId('auction-1') });

      expect(Object.keys(body).sort()).toEqual([...SUMMARY_KEYS, 'bids', 'bidsTruncated', 'serverNow'].sort());
      expect(Object.keys(body.athlete).sort()).toEqual(['country', 'displayName', 'id']);
      expect(Object.keys(body.race).sort()).toEqual(['date', 'division', 'id', 'location', 'name', 'timezone']);
      expect(Object.keys(body.bids[0]).sort()).toEqual(['amountCents', 'bidderLabel', 'leading', 'placedAt']);
    });

    it('carries no forbidden key anywhere', async () => {
      const body = await controller.get({ auctionId: auctionId('auction-1') });

      expect(collectKeys(JSON.parse(JSON.stringify(body))).filter((key) => forbiddenKey.test(key))).toEqual([]);
    });

    it('leaks no bidder id, bid id or full athlete name in any value', async () => {
      const body = JSON.stringify(await controller.get({ auctionId: auctionId('auction-1') }));

      expect(body).not.toMatch(/secret-bid|secret-bidder|Kowalski/);
    });

    it('gives distinct labels to distinct bidders and the same label to the same bidder', async () => {
      const body = await controller.get({ auctionId: auctionId('auction-1') });

      expect(body.bids.map((bid) => bid.bidderLabel)).toEqual(['Bidder #1', 'Bidder #2', 'Bidder #1']);
    });

    it('serializes dates as ISO strings', async () => {
      const body = JSON.parse(JSON.stringify(await controller.get({ auctionId: auctionId('auction-1') }))) as {
        serverNow: string;
        closeAt: string;
        bids: { placedAt: string }[];
      };

      expect(new Date(body.serverNow).toISOString()).toBe(body.serverNow);
      expect(new Date(body.closeAt).toISOString()).toBe(body.closeAt);
      expect(new Date(body.bids[0].placedAt).toISOString()).toBe(body.bids[0].placedAt);
    });
  });

  describe('when serving the list', () => {
    beforeEach(() => {
      const { bids: _bids, ...summaryRecord } = detailRecord();

      db.findPage.mockResolvedValue([summaryRecord]);
      db.countVisibleBids.mockResolvedValue(new Map([[auctionId('auction-1'), 3]]));
    });

    it('exposes exactly the summary keys per item', async () => {
      const body = await controller.list(Object.assign(new ListPublicAuctionsQueryDto(), {}));

      expect(Object.keys(body).sort()).toEqual(['items', 'nextCursor', 'serverNow']);
      expect(Object.keys(body.items[0]).sort()).toEqual([...SUMMARY_KEYS].sort());
    });

    it('carries no forbidden key and no bid history', async () => {
      const body = await controller.list(Object.assign(new ListPublicAuctionsQueryDto(), {}));
      const keys = collectKeys(JSON.parse(JSON.stringify(body)));

      expect(keys.filter((key) => forbiddenKey.test(key))).toEqual([]);
      expect(keys).not.toContain('bids');
      expect(JSON.stringify(body)).not.toMatch(/secret-bid|secret-bidder|Kowalski/);
    });
  });
});

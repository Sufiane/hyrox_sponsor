import type { BidderBidItemJson, BidderBidListJson } from '@hyrox-sponsor/shared/bidder-portal';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { athleteId, auctionId, bidderId, bidId, raceId } from '../common/ids';
import { cents } from '../common/money';
import { BidderAuthenticator } from './bidder-authenticator';
import type { BidderAuctionRecord } from './bidder-portal-record';
import { BidderPortalController } from './bidder-portal.controller';
import { BidderPortalDb } from './bidder-portal.db';
import { BidderPortalService } from './bidder-portal.service';
import { GetBidderAuctionUsecase } from './usecases/get-bidder-auction/get-bidder-auction.usecase';

const forbiddenKey = /email|token|stripe|reason|resolution|mediaKey|rejection|commission|bidderId|bidId|escrow/i;

const LIST_KEYS: (keyof BidderBidListJson)[] = ['items', 'serverNow', 'truncated'];
const ITEM_KEYS: (keyof BidderBidItemJson)[] = [
  'athlete',
  'auctionId',
  'auctionStatus',
  'closeAt',
  'currentBidCents',
  'disputeState',
  'myBidCents',
  'proofState',
  'race',
  'standing',
  'zone',
];

function collectKeys(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => collectKeys(item));
  }

  if (value === null || typeof value !== 'object') {
    return [];
  }

  return Object.entries(value).flatMap(([key, nested]) => [key, ...collectKeys(nested)]);
}

function wonRecord(): BidderAuctionRecord {
  return {
    auctionId: auctionId('auction-1'),
    zone: 'LEFT_PEC',
    status: 'CLOSED',
    outcome: 'PROOF_APPROVED',
    closeAt: new Date('2026-12-20T10:00:00Z'),
    athlete: { id: athleteId('athlete-1'), name: 'Sam Kowalski' },
    race: { id: raceId('race-1'), name: 'Hyrox Chicago', date: new Date('2027-01-01T10:00:00Z') },
    myBids: [{ id: bidId('secret-bid-1'), amountCents: cents(9_000), placedAt: new Date(), status: 'WON' }],
    standingAmountCents: cents(9_000),
    proofReviewStatus: 'APPROVED',
    latestDisputeStatus: 'OPEN',
  };
}

describe('bidder portal list contract', () => {
  let db: DeepMockProxy<BidderPortalDb>;
  let controller: BidderPortalController;

  beforeEach(() => {
    db = mockDeep<BidderPortalDb>();
    const authenticator = mockDeep<BidderAuthenticator>();

    authenticator.authenticate.mockResolvedValue(bidderId('secret-bidder-1'));
    db.listBidderAuctionRows.mockResolvedValue([wonRecord()]);
    controller = new BidderPortalController(
      new BidderPortalService(db, authenticator, mockDeep<GetBidderAuctionUsecase>()),
    );
  });

  describe('when serving the list', () => {
    it('exposes exactly the shared keys at every level', async () => {
      const body = await controller.listBids('token');

      expect(Object.keys(body).sort()).toEqual(LIST_KEYS);
      expect(Object.keys(body.items[0]).sort()).toEqual(ITEM_KEYS);
      expect(Object.keys(body.items[0].athlete).sort()).toEqual(['displayName', 'id']);
      expect(Object.keys(body.items[0].race).sort()).toEqual(['date', 'id', 'name']);
    });

    it('carries no forbidden key anywhere', async () => {
      const body = await controller.listBids('token');

      expect(collectKeys(JSON.parse(JSON.stringify(body))).filter((key) => forbiddenKey.test(key))).toEqual([]);
    });

    it('leaks no bid id, bidder id or full athlete name in any value', async () => {
      const body = JSON.stringify(await controller.listBids('token'));

      expect(body).not.toMatch(/secret-bid|secret-bidder|Kowalski/);
    });
  });
});

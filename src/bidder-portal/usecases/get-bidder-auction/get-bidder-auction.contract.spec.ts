import type { BidderAuctionDetailJson } from '@hyrox-sponsor/shared/bidder-portal';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { athleteId, auctionId, bidderId, bidId, raceId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { BidderAuthenticator } from '../../bidder-authenticator';
import { GetBidderAuctionUsecase } from './get-bidder-auction.usecase';
import { GetBidderAuctionUsecaseDb, type BidderAuctionDetailRecord } from './get-bidder-auction.usecase.db';

const forbiddenKey = /email|token|stripe|reason|resolution|mediaKey|rejection|commission|bidderId|bidId|escrow/i;

const DETAIL_KEYS: (keyof BidderAuctionDetailJson)[] = [
  'athlete',
  'auctionId',
  'auctionStatus',
  'canRaiseDispute',
  'closeAt',
  'currentBidCents',
  'dispute',
  'myBids',
  'proof',
  'race',
  'serverNow',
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

function record(overrides: Partial<BidderAuctionDetailRecord> = {}): BidderAuctionDetailRecord {
  return {
    auctionId: auctionId('auction-1'),
    zone: 'LEFT_PEC',
    status: 'CLOSED',
    outcome: 'PROOF_APPROVED',
    closeAt: new Date('2026-12-20T10:00:00Z'),
    proofDeadlineAt: null,
    athlete: { id: athleteId('athlete-1'), name: 'Sam Kowalski' },
    race: { id: raceId('race-1'), name: 'Hyrox Chicago', location: 'Chicago', date: new Date('2027-01-01T10:00:00Z') },
    myBids: [{ id: bidId('secret-bid-1'), amountCents: cents(9_000), placedAt: new Date(), status: 'WON' }],
    standingAmountCents: cents(9_000),
    proof: {
      reviewStatus: 'APPROVED',
      submittedAt: new Date('2026-12-21T10:00:00Z'),
      reviewedAt: new Date('2026-12-22T10:00:00Z'),
      mediaKind: 'PHOTO',
    },
    latestDispute: { status: 'OPEN', createdAt: new Date('2026-12-23T10:00:00Z'), resolvedAt: null },
    ...overrides,
  };
}

describe('bidder auction detail contract', () => {
  let db: DeepMockProxy<GetBidderAuctionUsecaseDb>;
  let usecase: GetBidderAuctionUsecase;

  beforeEach(() => {
    db = mockDeep<GetBidderAuctionUsecaseDb>();

    const authenticator = mockDeep<BidderAuthenticator>();

    authenticator.authenticate.mockResolvedValue(bidderId('secret-bidder-1'));
    usecase = new GetBidderAuctionUsecase(db, authenticator);
  });

  describe('when serving a winner', () => {
    beforeEach(() => {
      db.findBidderAuction.mockResolvedValue(record());
    });

    it('exposes exactly the shared keys at every level', async () => {
      const body = await usecase.execute({ auctionId: auctionId('auction-1'), bidderToken: 'token' });

      expect(Object.keys(body).sort()).toEqual(DETAIL_KEYS);
      expect(Object.keys(body.athlete).sort()).toEqual(['displayName', 'id']);
      expect(Object.keys(body.race).sort()).toEqual(['date', 'id', 'location', 'name']);
      expect(Object.keys(body.myBids[0]).sort()).toEqual(['amountCents', 'placedAt', 'status']);
      expect(Object.keys(body.proof ?? {}).sort()).toEqual([
        'deadlineAt',
        'mediaKind',
        'reviewedAt',
        'state',
        'submittedAt',
      ]);
      expect(Object.keys(body.dispute ?? {}).sort()).toEqual(['canRaise', 'raisedAt', 'resolvedAt', 'state']);
    });

    it('carries no forbidden key and leaks no id or full name', async () => {
      const body = await usecase.execute({ auctionId: auctionId('auction-1'), bidderToken: 'token' });

      expect(collectKeys(JSON.parse(JSON.stringify(body))).filter((key) => forbiddenKey.test(key))).toEqual([]);
      expect(JSON.stringify(body)).not.toMatch(/secret-bid|secret-bidder|Kowalski/);
    });
  });

  describe('when serving a non-winner', () => {
    beforeEach(() => {
      db.findBidderAuction.mockResolvedValue(
        record({
          myBids: [{ id: bidId('secret-bid-2'), amountCents: cents(5_000), placedAt: new Date(), status: 'OUTBID' }],
        }),
      );
    });

    it('keeps the same key set with null proof and dispute', async () => {
      const body = await usecase.execute({ auctionId: auctionId('auction-1'), bidderToken: 'token' });

      expect(Object.keys(body).sort()).toEqual(DETAIL_KEYS);
      expect(body.proof).toBeNull();
      expect(body.dispute).toBeNull();
      expect(collectKeys(JSON.parse(JSON.stringify(body))).filter((key) => forbiddenKey.test(key))).toEqual([]);
    });
  });
});

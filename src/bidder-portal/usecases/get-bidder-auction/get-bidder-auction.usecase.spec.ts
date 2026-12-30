import { Logger } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { UnauthorizedError } from '../../../common/domain-error';
import { athleteId, auctionId, bidderId, bidId, raceId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { BidderAuthenticator } from '../../bidder-authenticator';
import type { PortalBid } from '../../bidder-portal-record';
import { GetBidderAuctionUsecase } from './get-bidder-auction.usecase';
import { GetBidderAuctionUsecaseDb, type BidderAuctionDetailRecord } from './get-bidder-auction.usecase.db';

const me = bidderId('bidder-1');
const input = { auctionId: auctionId('auction-1'), bidderToken: 'token-1' };

function bid(id: string, amount: number, placedAt: string, status: PortalBid['status']): PortalBid {
  return { id: bidId(id), amountCents: cents(amount), placedAt: new Date(placedAt), status };
}

function record(overrides: Partial<BidderAuctionDetailRecord> = {}): BidderAuctionDetailRecord {
  return {
    auctionId: auctionId('auction-1'),
    zone: 'LEFT_PEC',
    status: 'CLOSED',
    outcome: 'AWAITING_PROOF',
    closeAt: new Date('2026-12-20T10:00:00Z'),
    proofDeadlineAt: new Date('2026-12-27T10:00:00Z'),
    athlete: { id: athleteId('athlete-1'), name: 'Sam Kowalski' },
    race: { id: raceId('race-1'), name: 'Hyrox Chicago', location: 'Chicago', date: new Date('2027-01-01T10:00:00Z') },
    myBids: [bid('bid-1', 9_000, '2026-12-01T10:00:00Z', 'WON')],
    standingAmountCents: cents(9_000),
    proof: null,
    latestDispute: null,
    ...overrides,
  };
}

describe('GetBidderAuctionUsecase', () => {
  let db: DeepMockProxy<GetBidderAuctionUsecaseDb>;
  let authenticator: DeepMockProxy<BidderAuthenticator>;
  let usecase: GetBidderAuctionUsecase;
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-29T12:00:00Z'));
    db = mockDeep<GetBidderAuctionUsecaseDb>();
    authenticator = mockDeep<BidderAuthenticator>();
    usecase = new GetBidderAuctionUsecase(db, authenticator);
    authenticator.authenticate.mockResolvedValue(me);
    db.findBidderAuction.mockResolvedValue(record());
  });

  afterEach(() => {
    vi.useRealTimers();
    warn.mockRestore();
  });

  describe('when authentication fails', () => {
    beforeEach(() => {
      authenticator.authenticate.mockRejectedValue(new UnauthorizedError('bidder_token_required'));
    });

    it('rejects without querying the db', async () => {
      await expect(usecase.execute(input)).rejects.toMatchObject({ code: 'bidder_token_required' });
      expect(db.findBidderAuction).not.toHaveBeenCalled();
    });
  });

  describe('when the bidder has no bids on the auction', () => {
    beforeEach(() => {
      db.findBidderAuction.mockResolvedValue(null);
    });

    it('rejects with auction_not_found and logs the ids', async () => {
      await expect(usecase.execute(input)).rejects.toMatchObject({ code: 'auction_not_found' });
      expect(db.findBidderAuction).toHaveBeenCalledWith(input.auctionId, me);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('auction-1'));
    });
  });

  describe('when the record carries no bids for the bidder', () => {
    it('rejects with auction_not_found', async () => {
      db.findBidderAuction.mockResolvedValue(record({ myBids: [] }));

      await expect(usecase.execute(input)).rejects.toMatchObject({ code: 'auction_not_found' });
    });
  });

  describe('when the bidder is not the winner', () => {
    beforeEach(() => {
      db.findBidderAuction.mockResolvedValue(
        record({
          myBids: [bid('bid-1', 5_000, '2026-12-01T10:00:00Z', 'OUTBID')],
          standingAmountCents: cents(9_000),
          proof: {
            reviewStatus: 'APPROVED',
            submittedAt: new Date('2026-12-21T10:00:00Z'),
            reviewedAt: null,
            mediaKind: 'PHOTO',
          },
          latestDispute: { status: 'OPEN', createdAt: new Date('2026-12-22T10:00:00Z'), resolvedAt: null },
        }),
      );
    });

    it('returns standing and bids with no proof, no dispute and no raise right', async () => {
      const detail = await usecase.execute(input);

      expect(detail).toMatchObject({
        standing: 'outbid',
        currentBidCents: 9_000,
        proof: null,
        dispute: null,
        canRaiseDispute: false,
        serverNow: '2026-12-29T12:00:00.000Z',
        athlete: { id: 'athlete-1', displayName: 'Sam K.' },
      });
    });
  });

  describe('when the winner has no proof yet', () => {
    it('reports state none with the proof deadline', async () => {
      const detail = await usecase.execute(input);

      expect(detail.standing).toBe('won');
      expect(detail.proof).toEqual({
        state: 'none',
        submittedAt: null,
        reviewedAt: null,
        mediaKind: null,
        deadlineAt: '2026-12-27T10:00:00.000Z',
      });
      expect(detail.canRaiseDispute).toBe(false);
    });
  });

  describe('when the winner has a proof under review', () => {
    beforeEach(() => {
      db.findBidderAuction.mockResolvedValue(
        record({
          proof: {
            reviewStatus: 'PENDING',
            submittedAt: new Date('2026-12-21T10:00:00Z'),
            reviewedAt: null,
            mediaKind: 'VIDEO',
          },
        }),
      );
    });

    it('reports pending with the media kind and the deadline', async () => {
      const detail = await usecase.execute(input);

      expect(detail.proof).toEqual({
        state: 'pending',
        submittedAt: '2026-12-21T10:00:00.000Z',
        reviewedAt: null,
        mediaKind: 'VIDEO',
        deadlineAt: '2026-12-27T10:00:00.000Z',
      });
    });
  });

  describe('when the winner has an approved proof', () => {
    beforeEach(() => {
      db.findBidderAuction.mockResolvedValue(
        record({
          outcome: 'PROOF_APPROVED',
          proof: {
            reviewStatus: 'APPROVED',
            submittedAt: new Date('2026-12-21T10:00:00Z'),
            reviewedAt: new Date('2026-12-22T10:00:00Z'),
            mediaKind: 'PHOTO',
          },
        }),
      );
    });

    it('reports approved, no deadline, and allows a dispute', async () => {
      const detail = await usecase.execute(input);

      expect(detail.proof).toEqual({
        state: 'approved',
        submittedAt: '2026-12-21T10:00:00.000Z',
        reviewedAt: '2026-12-22T10:00:00.000Z',
        mediaKind: 'PHOTO',
        deadlineAt: null,
      });
      expect(detail.canRaiseDispute).toBe(true);
      expect(detail.dispute).toBeNull();
    });
  });

  describe('when the winner proof was rejected', () => {
    it('reports rejected and no raise right', async () => {
      db.findBidderAuction.mockResolvedValue(
        record({
          proof: {
            reviewStatus: 'REJECTED',
            submittedAt: new Date('2026-12-21T10:00:00Z'),
            reviewedAt: new Date('2026-12-22T10:00:00Z'),
            mediaKind: 'PHOTO',
          },
        }),
      );

      const detail = await usecase.execute(input);

      expect(detail.proof?.state).toBe('rejected');
      expect(detail.canRaiseDispute).toBe(false);
    });
  });

  describe('when the winner has a dispute', () => {
    it.each([
      ['OPEN', 'disputed', false],
      ['ARBITRATION', 'under_arbitration', false],
      ['RESOLVED_REFUND', 'resolved_refunded', false],
      ['RESOLVED_UPHELD', 'resolved_upheld', true],
    ] as const)('maps %s to %s with canRaise %s', async (status, state, canRaise) => {
      db.findBidderAuction.mockResolvedValue(
        record({
          outcome:
            status === 'RESOLVED_REFUND' ? 'REFUNDED' : status === 'RESOLVED_UPHELD' ? 'PROOF_APPROVED' : 'DISPUTED',
          proof: {
            reviewStatus: 'APPROVED',
            submittedAt: new Date('2026-12-21T10:00:00Z'),
            reviewedAt: new Date('2026-12-22T10:00:00Z'),
            mediaKind: 'PHOTO',
          },
          latestDispute: {
            status,
            createdAt: new Date('2026-12-23T10:00:00Z'),
            resolvedAt: status.startsWith('RESOLVED') ? new Date('2026-12-24T10:00:00Z') : null,
          },
        }),
      );

      const detail = await usecase.execute(input);

      expect(detail.dispute).toEqual({
        state,
        raisedAt: '2026-12-23T10:00:00.000Z',
        resolvedAt: status.startsWith('RESOLVED') ? '2026-12-24T10:00:00.000Z' : null,
        canRaise,
      });
      expect(detail.canRaiseDispute).toBe(canRaise);
    });
  });

  describe('when the auction was refunded', () => {
    it('reports refunded with proof data', async () => {
      db.findBidderAuction.mockResolvedValue(record({ outcome: 'REFUNDED' }));

      const detail = await usecase.execute(input);

      expect(detail.standing).toBe('refunded');
      expect(detail.proof?.state).toBe('none');
      expect(detail.proof?.deadlineAt).toBeNull();
    });
  });

  describe('when the athlete missed the proof deadline', () => {
    it('reports refunded without proof deadline or dispute rights', async () => {
      db.findBidderAuction.mockResolvedValue(record({ outcome: 'FORFEITED_FEE' }));

      const detail = await usecase.execute(input);

      expect(detail.standing).toBe('refunded');
      expect(detail.proof).toMatchObject({ state: 'none', deadlineAt: null });
      expect(detail.canRaiseDispute).toBe(false);
    });
  });

  describe('when the bidder has many bids', () => {
    it('lists the first 20 as given by the db and collapses over all of them', async () => {
      const many = Array.from({ length: 25 }, (_unused, index) =>
        bid(
          `bid-${index}`,
          2_000 + (24 - index) * 100,
          `2026-12-01T10:${String(59 - index).padStart(2, '0')}:00Z`,
          'OUTBID',
        ),
      );

      db.findBidderAuction.mockResolvedValue(record({ myBids: many, standingAmountCents: cents(1_000_000) }));

      const detail = await usecase.execute(input);

      expect(detail.myBids).toHaveLength(20);
      expect(detail.myBids[0]).toEqual({ amountCents: 4_400, placedAt: '2026-12-01T10:59:00.000Z', status: 'OUTBID' });
      expect(detail.standing).toBe('outbid');
    });
  });
});

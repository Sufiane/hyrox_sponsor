import type {
  BidderAuctionDetailJson,
  BidderBidItemJson,
  BidderBidListJson,
  BidderDisputeJson,
  BidderProofJson,
} from '@hyrox-sponsor/shared/bidder-portal';

export const PORTAL_NOW = '2999-01-01T12:00:00.000Z';

export function bidItemFixture(overrides: Partial<BidderBidItemJson> = {}): BidderBidItemJson {
  return {
    auctionId: 'auc_1',
    zone: 'LEFT_PEC',
    auctionStatus: 'OPEN',
    closeAt: '2999-01-02T12:00:00.000Z',
    athlete: { id: 'ath_1', displayName: 'Sam K.' },
    race: { id: 'race_1', name: 'Hyrox Berlin', date: '2999-01-18T09:00:00.000Z' },
    myBidCents: 12_000,
    currentBidCents: 12_000,
    standing: 'leading',
    proofState: null,
    disputeState: null,
    ...overrides,
  };
}

export function bidListFixture(overrides: Partial<BidderBidListJson> = {}): BidderBidListJson {
  return { items: [bidItemFixture()], truncated: false, serverNow: PORTAL_NOW, ...overrides };
}

export function proofFixture(overrides: Partial<BidderProofJson> = {}): BidderProofJson {
  return {
    state: 'approved',
    submittedAt: '2999-01-03T10:00:00.000Z',
    reviewedAt: '2999-01-04T10:00:00.000Z',
    mediaKind: 'PHOTO',
    deadlineAt: null,
    ...overrides,
  };
}

export function disputeFixture(overrides: Partial<BidderDisputeJson> = {}): BidderDisputeJson {
  return {
    state: 'disputed',
    raisedAt: '2999-01-05T10:00:00.000Z',
    resolvedAt: null,
    canRaise: false,
    ...overrides,
  };
}

export function auctionDetailFixture(overrides: Partial<BidderAuctionDetailJson> = {}): BidderAuctionDetailJson {
  return {
    auctionId: 'auc_1',
    zone: 'LEFT_PEC',
    auctionStatus: 'CLOSED',
    closeAt: '2999-01-02T12:00:00.000Z',
    athlete: { id: 'ath_1', displayName: 'Sam K.' },
    race: { id: 'race_1', name: 'Hyrox Berlin', location: 'Berlin', date: '2999-01-18T09:00:00.000Z' },
    standing: 'won',
    currentBidCents: 15_000,
    myBids: [
      { amountCents: 15_000, placedAt: '2999-01-02T11:00:00.000Z', status: 'WON' },
      { amountCents: 12_000, placedAt: '2999-01-01T11:00:00.000Z', status: 'OUTBID' },
    ],
    proof: proofFixture(),
    dispute: null,
    canRaiseDispute: true,
    serverNow: PORTAL_NOW,
    ...overrides,
  };
}

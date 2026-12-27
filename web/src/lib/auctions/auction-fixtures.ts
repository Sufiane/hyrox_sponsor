import type {
  PublicAuctionDetailJson,
  PublicAuctionListJson,
  PublicAuctionSummaryJson,
  PublicBidHistoryItemJson,
} from '@hyrox-sponsor/shared/public-auction';

export const FIXTURE_NOW = '2999-01-01T12:00:00.000Z';

export function summaryFixture(overrides: Partial<PublicAuctionSummaryJson> = {}): PublicAuctionSummaryJson {
  return {
    id: 'auc_1',
    zone: 'LEFT_PEC',
    state: 'held',
    status: 'OPEN',
    openAt: '2998-12-25T12:00:00.000Z',
    closeAt: '2999-01-02T12:00:00.000Z',
    floorPriceCents: 10_000,
    currentBidCents: 12_000,
    bidCount: 3,
    minNextBidCents: 12_600,
    athlete: { id: 'ath_1', displayName: 'Sam K.', country: 'ES' },
    race: {
      id: 'race_1',
      name: 'Hyrox Berlin',
      location: 'Berlin',
      date: '2999-01-18T09:00:00.000Z',
      timezone: 'Europe/Berlin',
      division: 'SINGLE_OPEN_MEN',
    },
    ...overrides,
  };
}

export function bidFixture(overrides: Partial<PublicBidHistoryItemJson> = {}): PublicBidHistoryItemJson {
  return {
    amountCents: 12_000,
    placedAt: '2999-01-01T11:00:00.000Z',
    bidderLabel: 'Bidder #3',
    leading: true,
    ...overrides,
  };
}

export function detailFixture(overrides: Partial<PublicAuctionDetailJson> = {}): PublicAuctionDetailJson {
  return {
    ...summaryFixture(),
    bids: [
      bidFixture(),
      bidFixture({
        amountCents: 11_000,
        bidderLabel: 'Bidder #2',
        leading: false,
        placedAt: '2999-01-01T10:00:00.000Z',
      }),
      bidFixture({
        amountCents: 10_000,
        bidderLabel: 'Bidder #1',
        leading: false,
        placedAt: '2999-01-01T09:00:00.000Z',
      }),
    ],
    bidsTruncated: false,
    serverNow: FIXTURE_NOW,
    ...overrides,
  };
}

export function listFixture(overrides: Partial<PublicAuctionListJson> = {}): PublicAuctionListJson {
  return { items: [summaryFixture()], nextCursor: null, serverNow: FIXTURE_NOW, ...overrides };
}

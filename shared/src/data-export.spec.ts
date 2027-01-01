import { DATA_EXPORT_SCHEMA_VERSION, type AthleteExportJson, type BidderExportJson } from './data-export.ts';

const athleteSample = {
  schemaVersion: 1,
  exportedAt: '2027-01-01T10:00:00.000Z',
  urlsExpireAt: '2027-01-01T10:15:00.000Z',
  profile: {
    id: 'athlete-1',
    name: 'Sam Kowalski',
    email: 'sam@example.com',
    country: 'ES',
    countryPublic: true,
    isAdult: true,
    adultAttestedAt: '2026-12-01T10:00:00.000Z',
    tosAcceptedAt: '2026-12-01T10:00:00.000Z',
    tosVersion: '2026-12-01',
    strikeCount: 0,
    isBanned: false,
    bannedAt: null,
    banReason: null,
    lifetimeSponsorshipCents: 0,
    createdAt: '2026-12-01T10:00:00.000Z',
  },
  verificationState: {
    emailVerifiedAt: '2026-12-01T10:05:00.000Z',
    stripeConnectAccountId: null,
    stripeConnectDetailsSubmitted: false,
    stripeConnectPayoutsEnabled: false,
  },
  zoneFloorPrices: [{ zone: 'LEFT_PEC', floorPriceCents: 5_000 }],
  raceEntries: [
    {
      id: 'entry-1',
      raceName: 'Hyrox Chicago',
      raceDate: '2027-02-01T10:00:00.000Z',
      raceLocation: 'Chicago',
      division: 'SINGLE_OPEN_MEN',
      bibNumber: '1234',
      verificationStatus: 'VERIFIED',
      verificationSubmittedAt: '2026-12-02T10:00:00.000Z',
      verifiedAt: '2026-12-03T10:00:00.000Z',
      verificationRejectionReason: null,
      documentUrl: null,
      createdAt: '2026-12-01T12:00:00.000Z',
    },
  ],
  raceResults: [],
  auctions: [],
  disputes: [],
  strikes: [],
} satisfies AthleteExportJson;

const bidderSample = {
  schemaVersion: 1,
  exportedAt: '2027-01-01T10:00:00.000Z',
  profile: { email: 'bidder@example.com', cardBrand: 'visa', cardLast4: '4242', createdAt: '2026-12-01T10:00:00.000Z' },
  bids: [
    {
      auctionId: 'auction-1',
      zone: 'LEFT_PEC',
      athleteName: 'Sam Kowalski',
      amountCents: 9_000,
      placedAt: '2027-01-15T10:00:00.000Z',
      status: 'WON',
    },
  ],
  escrowTransactions: [
    {
      auctionId: 'auction-1',
      type: 'CAPTURED',
      amountCents: 9_000,
      captureBefore: null,
      createdAt: '2027-01-20T10:00:00.000Z',
    },
  ],
  disputes: [],
} satisfies BidderExportJson;

describe('data export contract', () => {
  describe('when the schema version is read', () => {
    it('equals 1', () => {
      expect(DATA_EXPORT_SCHEMA_VERSION).toBe(1);
    });
  });

  describe('when an export sample is typed', () => {
    it('satisfies AthleteExportJson', () => {
      expect(athleteSample.schemaVersion).toBe(DATA_EXPORT_SCHEMA_VERSION);
    });
  });

  describe('when a bidder export sample is typed', () => {
    it('satisfies BidderExportJson', () => {
      expect(bidderSample.schemaVersion).toBe(DATA_EXPORT_SCHEMA_VERSION);
    });
  });
});

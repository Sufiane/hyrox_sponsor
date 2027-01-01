import { Prisma } from '@prisma/client';
import type { AthleteExportRecord } from './athlete-export.db';
import { EXCLUDED_ATHLETE_FIELDS, EXPORTED_ATHLETE_FIELDS, toAthleteExportJson } from './athlete-export.mapper';

const EXPORTED_AT = new Date('2027-01-01T10:00:00.000Z');
const URLS_EXPIRE_AT = new Date('2027-01-01T10:15:00.000Z');

function baseRecord(overrides: Partial<AthleteExportRecord> = {}): AthleteExportRecord {
  return {
    id: 'athlete-1',
    name: 'Sam Kowalski',
    email: 'sam@example.com',
    country: 'ES',
    countryPublic: true,
    isAdult: true,
    adultAttestedAt: new Date('2026-12-01T10:00:00.000Z'),
    tosAcceptedAt: null,
    tosVersion: null,
    strikeCount: 0,
    isBanned: false,
    bannedAt: null,
    banReason: null,
    lifetimeSponsorshipCents: 0,
    createdAt: new Date('2026-12-01T09:00:00.000Z'),
    emailVerifiedAt: null,
    stripeConnectAccountId: null,
    stripeConnectDetailsSubmitted: false,
    stripeConnectPayoutsEnabled: false,
    zoneFloorPrices: [{ zone: 'LEFT_PEC', floorPriceCents: 5_000 }],
    strikes: [],
    raceEntries: [],
    storageKeys: [],
    ...overrides,
  };
}

function entryRow(
  overrides: Record<string, unknown> = {},
  auctions: unknown[] = [],
  raceResult: unknown = null,
): AthleteExportRecord['raceEntries'][number] {
  return {
    id: 'entry-1',
    division: 'SINGLE_OPEN_MEN',
    bibNumber: '1234',
    verificationStatus: 'VERIFIED',
    verificationDocumentKey: null,
    verificationSubmittedAt: null,
    verifiedAt: null,
    verificationRejectionReason: null,
    createdAt: new Date('2026-12-01T12:00:00.000Z'),
    race: { name: 'Hyrox Chicago', date: new Date('2027-02-01T10:00:00.000Z'), location: 'Chicago' },
    raceResult,
    auctions,
    ...overrides,
  } as AthleteExportRecord['raceEntries'][number];
}

function auctionRow(overrides: Record<string, unknown> = {}): unknown {
  return {
    id: 'auction-1',
    zone: 'LEFT_PEC',
    floorPriceCents: 5_000,
    openAt: new Date('2027-01-10T00:00:00.000Z'),
    closeAt: new Date('2027-01-20T00:00:00.000Z'),
    proofDeadlineAt: null,
    status: 'CLOSED',
    outcome: 'COMPLETED',
    commissionCents: 1_000,
    processingFeeCents: 300,
    paidOutAt: null,
    bids: [{ amountCents: 9_000, placedAt: new Date('2027-01-15T00:00:00.000Z'), status: 'WON' }],
    sponsorshipProof: null,
    disputes: [],
    ...overrides,
  };
}

function exportOf(
  record: AthleteExportRecord,
  documentUrls = new Map<string, string>(),
): ReturnType<typeof toAthleteExportJson> {
  return toAthleteExportJson(record, { exportedAt: EXPORTED_AT, urlsExpireAt: URLS_EXPIRE_AT, documentUrls });
}

describe('toAthleteExportJson', () => {
  describe('when mapping the header', () => {
    it('stamps the schema version and ISO export time', () => {
      const json = exportOf(baseRecord());

      expect(json.schemaVersion).toBe(1);
      expect(json.exportedAt).toBe('2027-01-01T10:00:00.000Z');
      expect(json.urlsExpireAt).toBe('2027-01-01T10:15:00.000Z');
    });

    it('converts Date values to ISO strings', () => {
      const json = exportOf(baseRecord());

      expect(json.profile.createdAt).toBe('2026-12-01T09:00:00.000Z');
      expect(json.profile.adultAttestedAt).toBe('2026-12-01T10:00:00.000Z');
      expect(json.profile.tosAcceptedAt).toBeNull();
    });
  });

  describe('when a race entry has a document key', () => {
    it('reads documentUrl from the signed url map', () => {
      const key = 'race-entries/abc/11111111-1111-1111-1111-111111111111.pdf';
      const record = baseRecord({ raceEntries: [entryRow({ verificationDocumentKey: key })] });

      const json = exportOf(record, new Map([[key, 'https://signed.example/doc']]));

      expect(json.raceEntries[0].documentUrl).toBe('https://signed.example/doc');
    });
  });

  describe('when a race entry has no document', () => {
    it('sets documentUrl to null', () => {
      const json = exportOf(baseRecord({ raceEntries: [entryRow()] }));

      expect(json.raceEntries[0].documentUrl).toBeNull();
    });
  });

  describe('when a document key has no signed url', () => {
    it('sets documentUrl to null', () => {
      const record = baseRecord({ raceEntries: [entryRow({ verificationDocumentKey: 'race-entries/x/y.pdf' })] });

      expect(exportOf(record).raceEntries[0].documentUrl).toBeNull();
    });
  });

  describe('when an entry has a race result', () => {
    it('exports the result with the signed proof photo url', () => {
      const result = {
        finishTimeSeconds: 4_000,
        proofPhotoKey: 'race-results/x/y.jpg',
        proofUrl: null,
        status: 'VERIFIED',
        rejectionReason: null,
        submittedAt: new Date('2027-02-02T10:00:00.000Z'),
        reviewedAt: null,
      };
      const record = baseRecord({ raceEntries: [entryRow({}, [], result)] });

      const json = exportOf(record, new Map([['race-results/x/y.jpg', 'https://signed.example/photo']]));

      expect(json.raceResults).toEqual([
        {
          raceEntryId: 'entry-1',
          finishTimeSeconds: 4_000,
          status: 'VERIFIED',
          proofUrl: null,
          proofPhotoUrl: 'https://signed.example/photo',
          rejectionReason: null,
          submittedAt: '2027-02-02T10:00:00.000Z',
          reviewedAt: null,
        },
      ]);
    });
  });

  describe('when an auction has bids, a proof and a dispute', () => {
    const proof = {
      mediaKey: 'sponsorship-proofs/a/b.mp4',
      mediaKind: 'VIDEO',
      submittedAt: new Date('2027-02-03T10:00:00.000Z'),
      reviewStatus: 'APPROVED',
      rejectionReason: null,
      reviewedAt: null,
    };
    const dispute = {
      id: 'dispute-1',
      reason: 'Logo too small',
      status: 'OPEN',
      resolutionNotes: null,
      createdAt: new Date('2027-02-04T10:00:00.000Z'),
      resolvedAt: null,
    };

    it('exports bids as amounts and times only', () => {
      const record = baseRecord({ raceEntries: [entryRow({}, [auctionRow()])] });

      expect(exportOf(record).auctions[0].bids).toEqual([
        { amountCents: 9_000, placedAt: '2027-01-15T00:00:00.000Z', status: 'WON' },
      ]);
    });

    it('signs the proof media url', () => {
      const record = baseRecord({ raceEntries: [entryRow({}, [auctionRow({ sponsorshipProof: proof })])] });

      const json = exportOf(record, new Map([[proof.mediaKey, 'https://signed.example/video']]));

      expect(json.auctions[0].sponsorshipProof?.mediaUrl).toBe('https://signed.example/video');
    });

    it('flattens disputes from every auction without the bidder identity', () => {
      const record = baseRecord({
        raceEntries: [entryRow({}, [auctionRow({ disputes: [{ ...dispute, raisedBy: 'bidder-secret-1' }] })])],
      });

      const json = exportOf(record);

      expect(json.disputes).toEqual([
        {
          id: 'dispute-1',
          auctionId: 'auction-1',
          reason: 'Logo too small',
          status: 'OPEN',
          resolutionNotes: null,
          createdAt: '2027-02-04T10:00:00.000Z',
          resolvedAt: null,
        },
      ]);
      expect(JSON.stringify(json)).not.toContain('bidder-secret-1');
    });
  });

  describe('when the athlete has strikes', () => {
    it('exports them without the staff reviewer id', () => {
      const strike = {
        id: 'strike-1',
        reason: 'no_proof',
        triggeringAuctionId: 'auction-1',
        excludedFromCount: null,
        reversedAt: null,
        createdAt: new Date('2027-02-05T10:00:00.000Z'),
      };

      const json = exportOf(baseRecord({ strikes: [{ ...strike, reversedBy: 'staff-1' }] as never }));

      expect(json.strikes).toEqual([{ ...strike, createdAt: '2027-02-05T10:00:00.000Z' }]);
    });
  });
});

describe('athlete export field decisions', () => {
  it('assigns every Prisma Athlete scalar to exactly one list', () => {
    const decided: string[] = [...EXPORTED_ATHLETE_FIELDS, ...EXCLUDED_ATHLETE_FIELDS];

    expect([...decided].sort()).toEqual(Object.values(Prisma.AthleteScalarFieldEnum).sort());
  });
});

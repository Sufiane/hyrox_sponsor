import { Prisma } from '@prisma/client';
import type { BidderExportRecord } from './bidder-export.db';
import { EXCLUDED_BIDDER_FIELDS, EXPORTED_BIDDER_FIELDS, toBidderExportJson } from './bidder-export.mapper';

const EXPORTED_AT = new Date('2027-01-01T10:00:00.000Z');

function record(overrides: Partial<BidderExportRecord> = {}): BidderExportRecord {
  return {
    email: 'bidder@example.com',
    cardBrand: 'visa',
    cardLast4: '4242',
    createdAt: new Date('2026-12-01T09:00:00.000Z'),
    bids: [
      {
        amountCents: 9_000,
        placedAt: new Date('2027-01-15T10:00:00.000Z'),
        status: 'WON',
        auction: { id: 'auction-1', zone: 'LEFT_PEC', raceEntry: { athlete: { name: 'Sam Kowalski' } } },
        escrowTransactions: [
          {
            type: 'CAPTURED',
            amountCents: 9_000,
            captureBefore: null,
            createdAt: new Date('2027-01-20T10:00:00.000Z'),
          },
        ],
      },
    ],
    disputes: [],
    ...overrides,
  };
}

describe('toBidderExportJson', () => {
  describe('when mapping a bidder', () => {
    it('stamps the schema version and maps the profile', () => {
      const json = toBidderExportJson(record(), EXPORTED_AT);

      expect(json.schemaVersion).toBe(1);
      expect(json.exportedAt).toBe('2027-01-01T10:00:00.000Z');
      expect(json.profile).toEqual({
        email: 'bidder@example.com',
        cardBrand: 'visa',
        cardLast4: '4242',
        createdAt: '2026-12-01T09:00:00.000Z',
      });
    });

    it('exposes the athlete public name only on each bid', () => {
      const json = toBidderExportJson(record(), EXPORTED_AT);

      expect(json.bids).toEqual([
        {
          auctionId: 'auction-1',
          zone: 'LEFT_PEC',
          athleteName: 'Sam Kowalski',
          amountCents: 9_000,
          placedAt: '2027-01-15T10:00:00.000Z',
          status: 'WON',
        },
      ]);
    });

    it('flattens escrow transactions with the auction id', () => {
      const json = toBidderExportJson(record(), EXPORTED_AT);

      expect(json.escrowTransactions).toEqual([
        {
          auctionId: 'auction-1',
          type: 'CAPTURED',
          amountCents: 9_000,
          captureBefore: null,
          createdAt: '2027-01-20T10:00:00.000Z',
        },
      ]);
    });
  });

  describe('when the bidder raised disputes', () => {
    it('maps them to ISO strings', () => {
      const dispute = {
        id: 'dispute-1',
        auctionId: 'auction-1',
        reason: 'Logo too small',
        status: 'RESOLVED_REFUND' as const,
        resolutionNotes: 'Refunded',
        createdAt: new Date('2027-02-04T10:00:00.000Z'),
        resolvedAt: new Date('2027-02-06T10:00:00.000Z'),
      };

      const json = toBidderExportJson(record({ disputes: [dispute] }), EXPORTED_AT);

      expect(json.disputes).toEqual([
        { ...dispute, createdAt: '2027-02-04T10:00:00.000Z', resolvedAt: '2027-02-06T10:00:00.000Z' },
      ]);
    });
  });

  describe('when the bidder has no activity', () => {
    it('returns empty sections', () => {
      const json = toBidderExportJson(record({ bids: [] }), EXPORTED_AT);

      expect(json.bids).toEqual([]);
      expect(json.escrowTransactions).toEqual([]);
      expect(json.disputes).toEqual([]);
    });
  });
});

describe('bidder export field decisions', () => {
  it('assigns every Prisma Bidder scalar to exactly one list', () => {
    const decided: string[] = [...EXPORTED_BIDDER_FIELDS, ...EXCLUDED_BIDDER_FIELDS];

    expect([...decided].sort()).toEqual(Object.values(Prisma.BidderScalarFieldEnum).sort());
  });
});

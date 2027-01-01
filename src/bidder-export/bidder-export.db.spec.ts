import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { BidderId } from '../common/ids';
import type { PrismaService } from '../prisma/prisma.service';
import { BidderExportDb, BIDDER_EXPORT_DISPUTE_SELECT, BIDDER_EXPORT_SELECT } from './bidder-export.db';
import { EXCLUDED_BIDDER_FIELDS, EXPORTED_BIDDER_FIELDS } from './bidder-export.mapper';

const FORBIDDEN_KEYS = [
  'tokenVersion',
  'defaultPaymentMethodId',
  'stripeCustomerId',
  'recoveryTokens',
  'tokenHash',
  'stripePaymentIntentId',
  'raisedBy',
  'email',
];

function collectKeys(value: unknown): string[] {
  if (value === null || typeof value !== 'object') {
    return [];
  }

  return Object.entries(value).flatMap(([key, nested]) => [key, ...collectKeys(nested)]);
}

describe('BidderExportDb', () => {
  const id = 'bidder-1' as BidderId;
  const bidderRow = { email: 'bidder@example.com', cardBrand: 'visa', cardLast4: '4242', bids: [] };
  let prisma: DeepMockProxy<PrismaService>;
  let db: BidderExportDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new BidderExportDb(prisma);
  });

  describe('when the bidder exists', () => {
    beforeEach(() => {
      prisma.bidder.findUnique.mockResolvedValue(bidderRow as never);
      prisma.dispute.findMany.mockResolvedValue([{ id: 'dispute-1' }] as never);
    });

    it('reads the bidder once by id with the allow-list select', async () => {
      await db.load(id);

      expect(prisma.bidder.findUnique).toHaveBeenCalledTimes(1);
      expect(prisma.bidder.findUnique).toHaveBeenCalledWith({ where: { id }, select: BIDDER_EXPORT_SELECT });
    });

    it('reads the disputes the bidder raised', async () => {
      await db.load(id);

      expect(prisma.dispute.findMany).toHaveBeenCalledWith({
        where: { raisedBy: id },
        orderBy: { createdAt: 'asc' },
        select: BIDDER_EXPORT_DISPUTE_SELECT,
      });
    });

    it('returns the bidder row with its disputes', async () => {
      await expect(db.load(id)).resolves.toEqual({ ...bidderRow, disputes: [{ id: 'dispute-1' }] });
    });

    it('selects no secret, token, payment-method or other-party key', () => {
      const keys = [...collectKeys(BIDDER_EXPORT_SELECT.bids), ...collectKeys(BIDDER_EXPORT_DISPUTE_SELECT)];

      for (const forbidden of FORBIDDEN_KEYS) {
        expect(keys).not.toContain(forbidden);
      }
    });

    it('selects every exported bidder field and no excluded one', () => {
      for (const field of EXPORTED_BIDDER_FIELDS) {
        expect(BIDDER_EXPORT_SELECT).toHaveProperty(field, true);
      }

      for (const field of EXCLUDED_BIDDER_FIELDS) {
        expect(BIDDER_EXPORT_SELECT).not.toHaveProperty(field);
      }
    });
  });

  describe('when the bidder is missing', () => {
    it('returns null', async () => {
      prisma.bidder.findUnique.mockResolvedValue(null);
      prisma.dispute.findMany.mockResolvedValue([]);

      await expect(db.load(id)).resolves.toBeNull();
    });
  });
});

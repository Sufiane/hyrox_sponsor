import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { AuctionId } from '../../../common/ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { OpenPaymentRecoveryUsecaseDb } from './open-payment-recovery.usecase.db';

describe('OpenPaymentRecoveryUsecaseDb', () => {
  const auctionId = 'auction-1' as AuctionId;
  const deadlineAt = new Date('2026-12-13T12:00:00Z');
  let prisma: DeepMockProxy<PrismaService>;
  let db: OpenPaymentRecoveryUsecaseDb;

  function row(overrides: Record<string, unknown> = {}): never {
    return {
      outcome: 'PAYMENT_ACTION_REQUIRED',
      paymentActionDeadlineAt: deadlineAt,
      paymentActionIntentId: 'pi_1',
      zone: 'LEFT_PEC',
      raceEntry: { race: { name: 'Hyrox Zagreb' } },
      bids: [{ id: 'bid-1', amountCents: 5_000, bidder: { defaultPaymentMethodId: 'pm_1' } }],
      ...overrides,
    } as never;
  }

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new OpenPaymentRecoveryUsecaseDb(prisma);
  });

  describe('when the auction does not exist', () => {
    it('returns null', async () => {
      prisma.auction.findUnique.mockResolvedValue(null);

      await expect(db.loadForSession(auctionId)).resolves.toBeNull();
    });
  });

  describe('when the auction is waiting with one won bid', () => {
    beforeEach(() => {
      prisma.auction.findUnique.mockResolvedValue(row());
    });

    it('reads only the won bid', async () => {
      await db.loadForSession(auctionId);

      expect(prisma.auction.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: auctionId } }));
    });

    it('returns the session record', async () => {
      await expect(db.loadForSession(auctionId)).resolves.toEqual({
        outcome: 'PAYMENT_ACTION_REQUIRED',
        deadlineAt,
        paymentIntentId: 'pi_1',
        wonBidId: 'bid-1',
        amountCents: 5_000,
        zone: 'LEFT_PEC',
        raceName: 'Hyrox Zagreb',
        bidderPaymentMethodId: 'pm_1',
      });
    });
  });

  describe('when the auction has no won bid', () => {
    it('returns a null won bid id', async () => {
      prisma.auction.findUnique.mockResolvedValue(row({ bids: [] }));

      await expect(db.loadForSession(auctionId)).resolves.toEqual(
        expect.objectContaining({ wonBidId: null, amountCents: null, bidderPaymentMethodId: null }),
      );
    });
  });

  describe('when the auction has no deadline or intent', () => {
    it('returns null fields', async () => {
      prisma.auction.findUnique.mockResolvedValue(row({ paymentActionDeadlineAt: null, paymentActionIntentId: null }));

      await expect(db.loadForSession(auctionId)).resolves.toEqual(
        expect.objectContaining({ deadlineAt: null, paymentIntentId: null }),
      );
    });
  });
});

import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { stripePaymentIntentId } from '../common/stripe-ids';
import type { PrismaService } from '../prisma/prisma.service';
import { ChargeDisputeDb } from './charge-dispute.db';

describe('ChargeDisputeDb', () => {
  const paymentIntentId = stripePaymentIntentId('pi_1');
  let prisma: DeepMockProxy<PrismaService>;
  let db: ChargeDisputeDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new ChargeDisputeDb(prisma);
  });

  describe('findAuctionByPaymentIntent', () => {
    describe('when no captured ledger row matches the intent', () => {
      it('returns null', async () => {
        prisma.escrowTransaction.findUnique.mockResolvedValue(null);

        await expect(db.findAuctionByPaymentIntent(paymentIntentId)).resolves.toBeNull();
      });
    });

    describe('when the auction has no transfer yet', () => {
      beforeEach(() => {
        prisma.escrowTransaction.findUnique.mockResolvedValue({
          bid: { auctionId: 'auction-1', auction: { stripeTransferId: null } },
        } as never);
      });

      it('looks up the captured row by intent', async () => {
        await db.findAuctionByPaymentIntent(paymentIntentId);

        expect(prisma.escrowTransaction.findUnique).toHaveBeenCalledWith(
          expect.objectContaining({
            where: { stripePaymentIntentId_type: { stripePaymentIntentId: paymentIntentId, type: 'CAPTURED' } },
          }),
        );
      });

      it('reports the auction as not paid out', async () => {
        await expect(db.findAuctionByPaymentIntent(paymentIntentId)).resolves.toEqual({
          auctionId: 'auction-1',
          hasTransfer: false,
        });
      });
    });

    describe('when the auction has a transfer', () => {
      it('reports the auction as paid out', async () => {
        prisma.escrowTransaction.findUnique.mockResolvedValue({
          bid: { auctionId: 'auction-1', auction: { stripeTransferId: 'tr_1' } },
        } as never);

        await expect(db.findAuctionByPaymentIntent(paymentIntentId)).resolves.toMatchObject({ hasTransfer: true });
      });
    });
  });
});

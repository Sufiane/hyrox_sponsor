import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { InvalidValueError } from '../../../common/domain-error';
import type { BidderId } from '../../../common/ids';
import { stripeCustomerId } from '../../../common/stripe-ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { ReissueBidderTokenUsecaseDb } from './reissue-bidder-token.usecase.db';

describe('ReissueBidderTokenUsecaseDb', () => {
  const id = 'bidder-1' as BidderId;
  let prisma: DeepMockProxy<PrismaService>;
  let db: ReissueBidderTokenUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new ReissueBidderTokenUsecaseDb(prisma);
  });

  describe('findById', () => {
    describe('when the bidder has a stripe customer', () => {
      beforeEach(() => {
        prisma.bidder.findUnique.mockResolvedValue({ id: 'bidder-1', stripeCustomerId: 'cus_1' } as never);
      });

      it('reads the row by id', async () => {
        await db.findById(id);

        expect(prisma.bidder.findUnique).toHaveBeenCalledWith({ where: { id } });
      });

      it('returns the row with the branded customer id', async () => {
        expect(await db.findById(id)).toEqual({ id: 'bidder-1', stripeCustomerId: stripeCustomerId('cus_1') });
      });
    });

    describe('when the bidder has no stripe customer', () => {
      beforeEach(() => {
        prisma.bidder.findUnique.mockResolvedValue({ id: 'bidder-1', stripeCustomerId: null } as never);
      });

      it('returns a null customer id', async () => {
        expect(await db.findById(id)).toEqual({ id: 'bidder-1', stripeCustomerId: null });
      });
    });

    describe('when the stored customer id is malformed', () => {
      beforeEach(() => {
        prisma.bidder.findUnique.mockResolvedValue({ id: 'bidder-1', stripeCustomerId: 'xyz_1' } as never);
      });

      it('throws stripe_customer_id_invalid', async () => {
        await expect(db.findById(id)).rejects.toEqual(new InvalidValueError('stripe_customer_id_invalid'));
      });
    });

    describe('when the bidder does not exist', () => {
      beforeEach(() => {
        prisma.bidder.findUnique.mockResolvedValue(null);
      });

      it('returns null', async () => {
        expect(await db.findById(id)).toBeNull();
      });
    });
  });
});

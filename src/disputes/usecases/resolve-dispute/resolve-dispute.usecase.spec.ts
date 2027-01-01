import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { ConflictError, InvalidValueError, NotFoundError } from '../../../common/domain-error';
import { athleteId, bidderId, type AuctionId, type BidId, type DisputeId } from '../../../common/ids';
import { cents, type Cents } from '../../../common/money';
import { stripePaymentIntentId, stripeTransferId } from '../../../common/stripe-ids';
import { Notifier } from '../../../notifications/notifier';
import { DisputeNotifier } from '../../dispute-notifier';
import { StripeGateway } from '../../../stripe/stripe-gateway';
import type { ResolveDisputeInput } from './resolve-dispute-input';
import { ResolveDisputeUsecase } from './resolve-dispute.usecase';
import { ResolveDisputeUsecaseDb, type ResolveContext } from './resolve-dispute.usecase.db';

const athleteIdValue = athleteId('athlete-1');
const raisedByValue = bidderId('bidder-1');
const disputeIdValue = 'dispute-1' as DisputeId;
const auctionIdValue = 'auction-1' as AuctionId;
const bidIdValue = 'bid-1' as BidId;
const capturedAmount: Cents = cents(15_000);
const base: ResolveDisputeInput = { disputeId: disputeIdValue, decision: 'REFUND', resolutionNotes: null };

function context(overrides: Partial<ResolveContext> = {}): ResolveContext {
  return {
    disputeId: disputeIdValue,
    status: 'OPEN',
    auctionId: auctionIdValue,
    athleteId: athleteIdValue,
    raisedBy: raisedByValue,
    athleteName: 'Alex Runner',
    athleteEmail: 'alex@example.com',
    zone: 'LEFT_PEC',
    raceName: 'Hyrox London',
    bidderEmail: 'bidder@example.com',
    outcome: 'DISPUTED',
    transferId: null,
    wonBid: { bidId: bidIdValue, amountCents: capturedAmount },
    captured: { paymentIntentId: stripePaymentIntentId('pi_123'), amountCents: capturedAmount },
    hasRefunded: false,
    proofStatus: null,
    ...overrides,
  };
}

describe('ResolveDisputeUsecase', () => {
  let db: DeepMockProxy<ResolveDisputeUsecaseDb>;
  let stripe: DeepMockProxy<StripeGateway>;
  let notifier: DeepMockProxy<Notifier>;
  let disputeNotifier: DeepMockProxy<DisputeNotifier>;
  let usecase: ResolveDisputeUsecase;
  let warn: MockInstance;
  let error: MockInstance;

  beforeEach(async () => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    db = mockDeep<ResolveDisputeUsecaseDb>();
    stripe = mockDeep<StripeGateway>();
    notifier = mockDeep<Notifier>();
    notifier.send.mockResolvedValue(undefined);
    disputeNotifier = mockDeep<DisputeNotifier>();
    disputeNotifier.resolved.mockResolvedValue(undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        ResolveDisputeUsecase,
        { provide: ResolveDisputeUsecaseDb, useValue: db },
        { provide: StripeGateway, useValue: stripe },
        { provide: Notifier, useValue: notifier },
        { provide: DisputeNotifier, useValue: disputeNotifier },
      ],
    }).compile();
    usecase = moduleRef.get(ResolveDisputeUsecase);
    db.findResolveContext.mockResolvedValue(context());
    stripe.createRefund.mockResolvedValue(undefined);
    stripe.hasRefund.mockResolvedValue(false);
    db.refund.mockResolvedValue({ resolved: true, ban: null });
    db.uphold.mockResolvedValue({ resolved: true });
  });

  afterEach(() => {
    warn.mockRestore();
    error.mockRestore();
  });

  describe('when the dispute does not exist', () => {
    it('throws dispute_not_found and never touches stripe or the db write', async () => {
      db.findResolveContext.mockResolvedValue(null);

      await expect(usecase.execute(base)).rejects.toThrow(new NotFoundError('dispute_not_found'));
      expect(stripe.createRefund).not.toHaveBeenCalled();
      expect(db.refund).not.toHaveBeenCalled();
      expect(db.uphold).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalled();
    });
  });

  describe('when the dispute is already resolved', () => {
    it.each(['RESOLVED_REFUND', 'RESOLVED_UPHELD'] as const)(
      'throws dispute_already_resolved for %s',
      async (status) => {
        db.findResolveContext.mockResolvedValue(context({ status }));

        await expect(usecase.execute(base)).rejects.toThrow(new ConflictError('dispute_already_resolved'));
        expect(stripe.createRefund).not.toHaveBeenCalled();
        expect(db.refund).not.toHaveBeenCalled();
        expect(warn).toHaveBeenCalled();
      },
    );
  });

  describe('when the auction outcome is not DISPUTED', () => {
    it('throws dispute_not_actionable with an error log', async () => {
      db.findResolveContext.mockResolvedValue(context({ outcome: 'REFUNDED' }));

      await expect(usecase.execute(base)).rejects.toThrow(new ConflictError('dispute_not_actionable'));
      expect(stripe.createRefund).not.toHaveBeenCalled();
      expect(db.refund).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalled();
    });
  });

  describe('when the decision is REFUND and the captured amount matches the won bid', () => {
    it('calls stripe before the db write with the exact idempotency key', async () => {
      await expect(usecase.execute(base)).resolves.toBeUndefined();

      expect(stripe.createRefund).toHaveBeenCalledWith({
        paymentIntentId: stripePaymentIntentId('pi_123'),
        amountCents: 15_000,
        idempotencyKey: 'dispute-refund:dispute-1',
      });

      const [stripeArgs] = stripe.createRefund.mock.calls[0];
      const [refundArgs] = db.refund.mock.calls[0];

      expect(refundArgs).toMatchObject({
        disputeId: disputeIdValue,
        auctionId: auctionIdValue,
        athleteId: athleteIdValue,
        bidId: bidIdValue,
        paymentIntentId: stripePaymentIntentId('pi_123'),
        amountCents: 15_000,
        resolutionNotes: null,
      });
      expect(refundArgs.at).toBeInstanceOf(Date);

      const stripeOrder = stripe.createRefund.mock.invocationCallOrder[0];
      const refundOrder = db.refund.mock.invocationCallOrder[0];

      expect(stripeOrder).toBeLessThan(refundOrder);
      expect(stripeArgs).toBeDefined();
    });

    describe('when the refund strike bans the athlete', () => {
      const ban = { bannedAt: new Date('2026-12-13T10:00:00Z'), activeCount: 3 };

      beforeEach(() => {
        db.refund.mockResolvedValue({ resolved: true, ban });
      });

      it('logs a warning naming the athlete and the auction', async () => {
        await usecase.execute(base);

        expect(warn).toHaveBeenCalledWith(expect.stringContaining('athlete-1'));
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('auction-1'));
      });

      it('sends the ban notice to the athlete after the refund commits', async () => {
        await usecase.execute(base);

        expect(notifier.send).toHaveBeenCalledTimes(1);
        expect(notifier.send).toHaveBeenCalledWith(
          expect.objectContaining({
            kind: 'athlete_banned',
            to: 'alex@example.com',
            idempotencyKey: `athlete-1:athlete_banned:${ban.bannedAt.getTime()}`,
          }),
        );
        expect(db.refund.mock.invocationCallOrder[0]).toBeLessThan(notifier.send.mock.invocationCallOrder[0]);
      });

      describe('when the notifier throws', () => {
        beforeEach(() => {
          notifier.send.mockRejectedValue(new Error('provider said alex@example.com is bad'));
        });

        it('resolves and logs the failure without the recipient', async () => {
          await expect(usecase.execute(base)).resolves.toBeUndefined();

          const logged = warn.mock.calls.flat().join(' ');

          expect(logged).toContain('Error');
          expect(logged).not.toContain('alex@example.com');
        });
      });
    });

    describe('when the athlete email is invalid', () => {
      const ban = { bannedAt: new Date('2026-12-13T10:00:00Z'), activeCount: 3 };

      beforeEach(() => {
        db.findResolveContext.mockResolvedValue(context({ athleteEmail: 'not-an-email' }));
        db.refund.mockResolvedValue({ resolved: true, ban });
      });

      it('still resolves the dispute and sends no notice', async () => {
        await expect(usecase.execute(base)).resolves.toBeUndefined();

        expect(db.refund).toHaveBeenCalled();
        expect(notifier.send).not.toHaveBeenCalled();
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('ban notification skipped'));
      });
    });

    describe('when the refund strike does not ban the athlete', () => {
      it('sends no notice and logs no warning', async () => {
        await usecase.execute(base);

        expect(notifier.send).not.toHaveBeenCalled();
        expect(warn).not.toHaveBeenCalled();
      });
    });

    it('trims the resolution notes before the db write', async () => {
      await usecase.execute({
        disputeId: disputeIdValue,
        decision: 'REFUND',
        resolutionNotes: '  refunded the bidder  ',
      });

      const [refundArgs] = db.refund.mock.calls[0];

      expect(refundArgs.resolutionNotes).toBe('refunded the bidder');
    });

    it('normalizes a blank resolution note to null', async () => {
      await usecase.execute({ disputeId: disputeIdValue, decision: 'REFUND', resolutionNotes: '   ' });

      const [refundArgs] = db.refund.mock.calls[0];

      expect(refundArgs.resolutionNotes).toBeNull();
    });

    describe('when the db resolve misses', () => {
      it('re-reads the context and reports the terminal state', async () => {
        db.refund.mockResolvedValue({ resolved: false });
        db.findResolveContext
          .mockResolvedValueOnce(context())
          .mockResolvedValueOnce(context({ status: 'RESOLVED_REFUND' }));

        await expect(usecase.execute(base)).rejects.toThrow(new ConflictError('dispute_already_resolved'));
      });
    });
  });

  describe('when the dispute is resolved', () => {
    describe('when resolved by refund', () => {
      it('notifies both parties with the refund decision and amount', async () => {
        await usecase.execute(base);

        expect(disputeNotifier.resolved).toHaveBeenCalledWith(
          expect.objectContaining({
            disputeId: disputeIdValue,
            bidderEmail: 'bidder@example.com',
            athleteEmail: 'alex@example.com',
            amountCents: 15_000,
          }),
          'REFUND',
        );
      });
    });

    describe('when upheld', () => {
      it('notifies both parties with the upheld decision and the notes', async () => {
        await usecase.execute({ disputeId: disputeIdValue, decision: 'UPHOLD', resolutionNotes: 'valid' });

        expect(disputeNotifier.resolved).toHaveBeenCalledWith(
          expect.objectContaining({ resolutionNotes: 'valid' }),
          'UPHELD',
        );
      });
    });

    describe('when the bidder email is invalid', () => {
      it('still resolves and notifies the athlete only', async () => {
        db.findResolveContext.mockResolvedValue(context({ bidderEmail: 'not-an-email' }));

        await expect(usecase.execute(base)).resolves.toBeUndefined();

        expect(db.refund).toHaveBeenCalled();
        expect(disputeNotifier.resolved).toHaveBeenCalledWith(
          expect.objectContaining({ bidderEmail: null, athleteEmail: 'alex@example.com' }),
          'REFUND',
        );
      });
    });

    describe('when the resolve misses', () => {
      it('notifies nobody', async () => {
        db.refund.mockResolvedValue({ resolved: false });
        db.findResolveContext
          .mockResolvedValueOnce(context())
          .mockResolvedValueOnce(context({ status: 'RESOLVED_REFUND' }));

        await expect(usecase.execute(base)).rejects.toThrow(ConflictError);

        expect(disputeNotifier.resolved).not.toHaveBeenCalled();
      });
    });

    describe('when the dispute is already resolved', () => {
      it('notifies nobody', async () => {
        db.findResolveContext.mockResolvedValue(context({ status: 'RESOLVED_UPHELD' }));

        await expect(usecase.execute(base)).rejects.toThrow(ConflictError);

        expect(disputeNotifier.resolved).not.toHaveBeenCalled();
      });
    });
  });

  describe('when the stripe refund fails', () => {
    it('propagates the error with zero db writes', async () => {
      stripe.createRefund.mockRejectedValue(new Error('stripe unavailable'));

      await expect(usecase.execute(base)).rejects.toThrow('stripe unavailable');
      expect(db.refund).not.toHaveBeenCalled();
    });
  });

  describe('when the captured amount does not match the won bid', () => {
    it('throws captured_amount_mismatch without calling stripe', async () => {
      db.findResolveContext.mockResolvedValue(
        context({ captured: { paymentIntentId: stripePaymentIntentId('pi_123'), amountCents: cents(10_000) } }),
      );

      await expect(usecase.execute(base)).rejects.toThrow(new InvalidValueError('captured_amount_mismatch'));
      expect(stripe.createRefund).not.toHaveBeenCalled();
      expect(db.refund).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalled();
    });
  });

  describe('when the captured escrow row is missing', () => {
    it('throws captured_amount_mismatch without calling stripe', async () => {
      db.findResolveContext.mockResolvedValue(context({ captured: null }));

      await expect(usecase.execute(base)).rejects.toThrow(new InvalidValueError('captured_amount_mismatch'));
      expect(stripe.createRefund).not.toHaveBeenCalled();
      expect(db.refund).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalled();
    });
  });

  describe('when the won bid is missing', () => {
    it('throws captured_amount_mismatch without calling stripe', async () => {
      db.findResolveContext.mockResolvedValue(context({ wonBid: null }));

      await expect(usecase.execute(base)).rejects.toThrow(new InvalidValueError('captured_amount_mismatch'));
      expect(stripe.createRefund).not.toHaveBeenCalled();
      expect(db.refund).not.toHaveBeenCalled();
    });
  });

  describe('when a stripe transfer already exists', () => {
    it('throws dispute_refund_blocked without calling stripe', async () => {
      db.findResolveContext.mockResolvedValue(context({ transferId: stripeTransferId('tr_123') }));

      await expect(usecase.execute(base)).rejects.toThrow(new ConflictError('dispute_refund_blocked'));
      expect(stripe.createRefund).not.toHaveBeenCalled();
      expect(db.refund).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalled();
    });
  });

  describe('when the decision is UPHOLD and the proof is approved', () => {
    it('restores the auction to PROOF_APPROVED without touching stripe', async () => {
      db.findResolveContext.mockResolvedValue(context({ proofStatus: 'APPROVED' }));

      await expect(
        usecase.execute({ disputeId: disputeIdValue, decision: 'UPHOLD', resolutionNotes: 'proof checks out' }),
      ).resolves.toBeUndefined();

      const [upholdArgs] = db.uphold.mock.calls[0];

      expect(upholdArgs).toMatchObject({
        disputeId: disputeIdValue,
        auctionId: auctionIdValue,
        outcome: 'PROOF_APPROVED',
        bidderId: raisedByValue,
        resolutionNotes: 'proof checks out',
      });
      expect(upholdArgs.at).toBeInstanceOf(Date);
      expect(stripe.createRefund).not.toHaveBeenCalled();
      expect(db.refund).not.toHaveBeenCalled();
    });
  });

  describe('when the decision is UPHOLD and the proof is not approved', () => {
    it.each(['PENDING', 'REJECTED', null] as const)(
      'restores the auction to AWAITING_PROOF for proof %s',
      async (proofStatus) => {
        db.findResolveContext.mockResolvedValue(context({ proofStatus }));

        await usecase.execute({ disputeId: disputeIdValue, decision: 'UPHOLD', resolutionNotes: null });

        const [upholdArgs] = db.uphold.mock.calls[0];

        expect(upholdArgs.outcome).toBe('AWAITING_PROOF');
        expect(stripe.createRefund).not.toHaveBeenCalled();
      },
    );
  });

  describe('when the uphold db call misses', () => {
    it('re-reads the context and reports the terminal state', async () => {
      db.uphold.mockResolvedValue({ resolved: false });
      db.findResolveContext
        .mockResolvedValueOnce(context())
        .mockResolvedValueOnce(context({ status: 'RESOLVED_UPHELD' }));

      await expect(
        usecase.execute({ disputeId: disputeIdValue, decision: 'UPHOLD', resolutionNotes: null }),
      ).rejects.toThrow(new ConflictError('dispute_already_resolved'));
    });
  });

  describe('when a refunded ledger row already exists', () => {
    it('throws dispute_refund_blocked without calling stripe or the db', async () => {
      db.findResolveContext.mockResolvedValue(context({ hasRefunded: true }));

      await expect(
        usecase.execute({ disputeId: disputeIdValue, decision: 'UPHOLD', resolutionNotes: null }),
      ).rejects.toThrow(new ConflictError('dispute_refund_blocked'));
      expect(stripe.hasRefund).not.toHaveBeenCalled();
      expect(db.uphold).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalled();
    });
  });

  describe('when a stripe refund already exists', () => {
    it('throws dispute_refund_blocked without calling the db', async () => {
      stripe.hasRefund.mockResolvedValue(true);

      await expect(
        usecase.execute({ disputeId: disputeIdValue, decision: 'UPHOLD', resolutionNotes: null }),
      ).rejects.toThrow(new ConflictError('dispute_refund_blocked'));
      expect(stripe.hasRefund).toHaveBeenCalledWith(stripePaymentIntentId('pi_123'));
      expect(db.uphold).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalled();
    });
  });

  describe('when the uphold tx reports a refund race', () => {
    it('throws dispute_refund_blocked', async () => {
      db.uphold.mockResolvedValue({ resolved: false, blocked: true });

      await expect(
        usecase.execute({ disputeId: disputeIdValue, decision: 'UPHOLD', resolutionNotes: null }),
      ).rejects.toThrow(new ConflictError('dispute_refund_blocked'));
      expect(error).toHaveBeenCalled();
    });
  });

  describe('when the addressed dispute was already upheld and the auction was re-disputed', () => {
    it('throws dispute_already_resolved for the terminal dispute id', async () => {
      db.findResolveContext.mockResolvedValue(context({ status: 'RESOLVED_UPHELD', outcome: 'DISPUTED' }));

      await expect(
        usecase.execute({ disputeId: disputeIdValue, decision: 'REFUND', resolutionNotes: null }),
      ).rejects.toThrow(new ConflictError('dispute_already_resolved'));
      expect(stripe.createRefund).not.toHaveBeenCalled();
      expect(db.refund).not.toHaveBeenCalled();
    });
  });
});

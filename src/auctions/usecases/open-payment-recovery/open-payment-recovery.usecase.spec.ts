import { Logger } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { ConflictError, GoneError, UnauthorizedError } from '../../../common/domain-error';
import type { AuctionId, BidId } from '../../../common/ids';
import type { Cents } from '../../../common/money';
import { stripePaymentIntentId, stripePaymentMethodId } from '../../../common/stripe-ids';
import { StripeGateway, type RecoveryIntent } from '../../../stripe/stripe-gateway';
import { PaymentRecoveryTokenService } from '../../payment-recovery-token.service';
import { OpenPaymentRecoveryUsecase } from './open-payment-recovery.usecase';
import { OpenPaymentRecoveryUsecaseDb, type RecoverySessionRecord } from './open-payment-recovery.usecase.db';

const NOW = new Date('2026-12-12T12:00:00.000Z');
const RAW_TOKEN = 'raw.token.value';
const SECRET = 'pi_1_secret_abc';
const auctionId = 'auction-1' as AuctionId;
const bidId = 'bid-1' as BidId;
const intentId = stripePaymentIntentId('pi_1');
const intentMethod = stripePaymentMethodId('pm_intent');
const savedMethod = stripePaymentMethodId('pm_saved');

function record(overrides: Partial<RecoverySessionRecord> = {}): RecoverySessionRecord {
  return {
    outcome: 'PAYMENT_ACTION_REQUIRED',
    deadlineAt: new Date('2026-12-13T12:00:00.000Z'),
    paymentIntentId: intentId,
    wonBidId: bidId,
    amountCents: 5_000 as Cents,
    zone: 'LEFT_PEC',
    raceName: 'Hyrox Zagreb',
    bidderPaymentMethodId: savedMethod,
    ...overrides,
  };
}

function intent(overrides: Partial<RecoveryIntent> = {}): RecoveryIntent {
  return { id: intentId, status: 'confirmable', clientSecret: SECRET, paymentMethodId: intentMethod, ...overrides };
}

describe('OpenPaymentRecoveryUsecase', () => {
  let db: DeepMockProxy<OpenPaymentRecoveryUsecaseDb>;
  let stripe: DeepMockProxy<StripeGateway>;
  let tokens: DeepMockProxy<PaymentRecoveryTokenService>;
  let usecase: OpenPaymentRecoveryUsecase;
  let warn: MockInstance;
  let log: MockInstance;

  beforeEach(() => {
    db = mockDeep<OpenPaymentRecoveryUsecaseDb>();
    stripe = mockDeep<StripeGateway>();
    tokens = mockDeep<PaymentRecoveryTokenService>();
    tokens.verify.mockResolvedValue({ auctionId, bidId });
    db.loadForSession.mockResolvedValue(record());
    stripe.retrieveRecoveryIntent.mockResolvedValue(intent());
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    usecase = new OpenPaymentRecoveryUsecase(db, stripe, tokens);
  });

  afterEach(() => {
    warn.mockRestore();
    log.mockRestore();
  });

  describe('when the auction is waiting for the token bid', () => {
    it('returns the session', async () => {
      await expect(usecase.execute(RAW_TOKEN, NOW)).resolves.toEqual({
        amountCents: 5_000,
        zone: 'LEFT_PEC',
        raceName: 'Hyrox Zagreb',
        deadlineAt: new Date('2026-12-13T12:00:00.000Z'),
        clientSecret: SECRET,
        paymentMethodId: intentMethod,
      });
    });

    it('verifies the raw token', async () => {
      await usecase.execute(RAW_TOKEN, NOW);

      expect(tokens.verify).toHaveBeenCalledWith(RAW_TOKEN);
    });

    it('never logs the token or the client secret', async () => {
      await usecase.execute(RAW_TOKEN, NOW);

      const logged = JSON.stringify([...warn.mock.calls, ...log.mock.calls]);

      expect(logged).not.toContain(RAW_TOKEN);
      expect(logged).not.toContain(SECRET);
    });
  });

  describe('when the intent has no payment method', () => {
    beforeEach(() => {
      stripe.retrieveRecoveryIntent.mockResolvedValue(intent({ paymentMethodId: null }));
    });

    it('falls back to the bidder saved card', async () => {
      await expect(usecase.execute(RAW_TOKEN, NOW)).resolves.toEqual(
        expect.objectContaining({ paymentMethodId: savedMethod }),
      );
    });
  });

  describe('when neither the intent nor the bidder has a card', () => {
    beforeEach(() => {
      stripe.retrieveRecoveryIntent.mockResolvedValue(intent({ paymentMethodId: null }));
      db.loadForSession.mockResolvedValue(record({ bidderPaymentMethodId: null }));
    });

    it('rejects with payment_not_confirmable', async () => {
      await expect(usecase.execute(RAW_TOKEN, NOW)).rejects.toThrow(ConflictError);
      await expect(usecase.execute(RAW_TOKEN, NOW)).rejects.toThrow('payment_not_confirmable');
    });
  });

  describe('when the token is invalid', () => {
    beforeEach(() => {
      tokens.verify.mockRejectedValue(new UnauthorizedError('recovery_token_invalid'));
    });

    it('rejects with recovery_token_invalid', async () => {
      await expect(usecase.execute(RAW_TOKEN, NOW)).rejects.toThrow('recovery_token_invalid');
    });

    it('reads nothing', async () => {
      await usecase.execute(RAW_TOKEN, NOW).catch(() => undefined);

      expect(db.loadForSession).not.toHaveBeenCalled();
      expect(stripe.retrieveRecoveryIntent).not.toHaveBeenCalled();
    });
  });

  describe.each([
    ['the auction does not exist', null],
    ['the auction is not waiting for a payment action', record({ outcome: 'AWAITING_PROOF' })],
    ['the won bid is another bid', record({ wonBidId: 'bid-2' as BidId })],
    ['there is no won bid', record({ wonBidId: null })],
    ['the deadline has passed', record({ deadlineAt: new Date('2026-12-12T12:00:00.000Z') })],
    ['the deadline is missing', record({ deadlineAt: null })],
    ['the intent id is missing', record({ paymentIntentId: null })],
  ])('when %s', (_name, loaded) => {
    beforeEach(() => {
      db.loadForSession.mockResolvedValue(loaded);
    });

    it('rejects with recovery_closed', async () => {
      await expect(usecase.execute(RAW_TOKEN, NOW)).rejects.toThrow(GoneError);
      await expect(usecase.execute(RAW_TOKEN, NOW)).rejects.toThrow('recovery_closed');
    });

    it('calls no Stripe', async () => {
      await usecase.execute(RAW_TOKEN, NOW).catch(() => undefined);

      expect(stripe.retrieveRecoveryIntent).not.toHaveBeenCalled();
    });

    it('warns with the auction id only', async () => {
      await usecase.execute(RAW_TOKEN, NOW).catch(() => undefined);

      expect(String(warn.mock.calls[0][0])).toContain('auction-1');
      expect(JSON.stringify(warn.mock.calls)).not.toContain(RAW_TOKEN);
    });
  });

  describe.each(['succeeded', 'canceled'] as const)('when the intent is %s', (status) => {
    beforeEach(() => {
      stripe.retrieveRecoveryIntent.mockResolvedValue(intent({ status }));
    });

    it('rejects with recovery_closed', async () => {
      await expect(usecase.execute(RAW_TOKEN, NOW)).rejects.toThrow('recovery_closed');
    });
  });

  describe('when the intent is processing', () => {
    beforeEach(() => {
      stripe.retrieveRecoveryIntent.mockResolvedValue(intent({ status: 'processing' }));
    });

    it('rejects with payment_not_confirmable', async () => {
      await expect(usecase.execute(RAW_TOKEN, NOW)).rejects.toThrow(ConflictError);
      await expect(usecase.execute(RAW_TOKEN, NOW)).rejects.toThrow('payment_not_confirmable');
    });
  });

  describe('when Stripe is unavailable', () => {
    beforeEach(() => {
      stripe.retrieveRecoveryIntent.mockRejectedValue(new Error('stripe_unavailable'));
    });

    it('propagates the error', async () => {
      await expect(usecase.execute(RAW_TOKEN, NOW)).rejects.toThrow('stripe_unavailable');
    });
  });
});

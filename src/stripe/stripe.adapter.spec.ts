import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { type MockInstance } from 'vitest';
import { normalizeEmail } from '../common/email';
import { InvalidValueError } from '../common/domain-error';
import { athleteId, auctionId, bidId, bidderId, type BidId } from '../common/ids';
import { cents } from '../common/money';
import {
  stripeConnectAccountId,
  stripeCustomerId,
  stripeDisputeId,
  stripePaymentIntentId,
  stripePaymentMethodId,
  stripeSetupIntentId,
  stripeTransferId,
} from '../common/stripe-ids';
import type { EnvironmentVariables } from '../config/env.validation';
import {
  StripeIdempotencyConflictError,
  StripeMisconfiguredError,
  StripeRejectedError,
  StripeUnavailableError,
} from '../common/stripe-errors';
import { PAYOUT_SCHEDULE, StripeAdapter } from './stripe.adapter';
import { STRIPE_API_VERSION } from './stripe-api-version';

const mocks = vi.hoisted(() => ({
  constructorArgs: vi.fn(),
  accountsCreate: vi.fn(),
  accountsRetrieve: vi.fn(),
  accountLinksCreate: vi.fn(),
  customersCreate: vi.fn(),
  setupIntentsCreate: vi.fn(),
  setupIntentsRetrieve: vi.fn(),
  paymentMethodsRetrieve: vi.fn(),
  paymentIntentsCreate: vi.fn(),
  paymentIntentsCancel: vi.fn(),
  paymentIntentsRetrieve: vi.fn(),
  paymentIntentsCapture: vi.fn(),
  paymentIntentsList: vi.fn(),
  disputesRetrieve: vi.fn(),
  disputesList: vi.fn(),
  transfersCreate: vi.fn(),
  transfersList: vi.fn(),
  refundsCreate: vi.fn(),
  refundsList: vi.fn(),
  constructEvent: vi.fn(),
}));

vi.mock('stripe', () => ({
  default: class FakeStripe {
    accounts = { create: mocks.accountsCreate, retrieve: mocks.accountsRetrieve };
    accountLinks = { create: mocks.accountLinksCreate };
    customers = { create: mocks.customersCreate };
    setupIntents = { create: mocks.setupIntentsCreate, retrieve: mocks.setupIntentsRetrieve };
    paymentMethods = { retrieve: mocks.paymentMethodsRetrieve };
    paymentIntents = {
      create: mocks.paymentIntentsCreate,
      cancel: mocks.paymentIntentsCancel,
      retrieve: mocks.paymentIntentsRetrieve,
      capture: mocks.paymentIntentsCapture,
      list: mocks.paymentIntentsList,
    };
    disputes = { retrieve: mocks.disputesRetrieve, list: mocks.disputesList };
    transfers = { create: mocks.transfersCreate, list: mocks.transfersList };
    refunds = { create: mocks.refundsCreate, list: mocks.refundsList };
    webhooks = { constructEvent: mocks.constructEvent };

    constructor(...args: unknown[]) {
      mocks.constructorArgs(...args);
    }
  },
}));

const ENV: Record<string, string> = {
  STRIPE_SECRET_KEY: 'sk_test_secret',
  STRIPE_PLATFORM_WEBHOOK_SECRET: 'whsec_platform',
  STRIPE_CONNECT_WEBHOOK_SECRET: 'whsec_connect',
  STRIPE_CONNECT_RETURN_URL: 'https://app.example.com/return',
  STRIPE_CONNECT_REFRESH_URL: 'https://app.example.com/refresh',
};

const config = {
  get: (key: string): string => ENV[key],
} as unknown as ConfigService<EnvironmentVariables, true>;

const ATHLETE = athleteId('athlete-1');
const BIDDER = bidderId('bidder-1');
const EMAIL = normalizeEmail('Ath@Example.com');

function rawAccount(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'acct_123',
    details_submitted: true,
    payouts_enabled: false,
    capabilities: { transfers: 'active' },
    requirements: { currently_due: ['individual.id_number'], disabled_reason: 'requirements.past_due' },
    ...overrides,
  };
}

function capturable(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'pi_1',
    status: 'requires_capture',
    latest_charge: { payment_method_details: { card: { capture_before: 1_764_000_000 } } },
    ...overrides,
  };
}

function rawSetupIntent(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'seti_123',
    client_secret: 'seti_123_secret_abc',
    status: 'succeeded',
    customer: 'cus_123',
    payment_method: 'pm_123',
    payment_method_types: ['card'],
    ...overrides,
  };
}

function rawCharge(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'pi_close',
    status: 'succeeded',
    amount: 5_000,
    created: 1_800_000_000,
    latest_charge: { amount_refunded: 0, disputed: false },
    metadata: { auctionId: 'auction-1', bidId: 'bid-1', bidderId: 'bidder-1', purpose: 'auction_close_charge' },
    ...overrides,
  };
}

function stripeFailure(type: string, message = 'raw stripe message'): Error {
  return Object.assign(new Error(message), { type, requestId: 'req_1' });
}

function stripeFailureWith(type: string, fields: Record<string, string>): Error {
  return Object.assign(stripeFailure(type), fields);
}

describe('StripeAdapter', () => {
  let adapter: StripeAdapter;
  let logError: MockInstance;
  let logWarn: MockInstance;
  let logLog: MockInstance;

  beforeEach(() => {
    vi.clearAllMocks();
    logError = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    logWarn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    logLog = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    adapter = new StripeAdapter(config);
  });

  afterEach(() => {
    logError.mockRestore();
    logWarn.mockRestore();
    logLog.mockRestore();
  });

  describe('when constructed', () => {
    it('configures the sdk with the pinned api version, retries and timeout', () => {
      expect(mocks.constructorArgs).toHaveBeenCalledWith('sk_test_secret', {
        apiVersion: STRIPE_API_VERSION,
        maxNetworkRetries: 2,
        timeout: 20_000,
      });
    });
  });

  describe('when creating an express account', () => {
    beforeEach(() => {
      mocks.accountsCreate.mockResolvedValue(rawAccount());
    });

    it('sends the express US individual request with the idempotency key', async () => {
      await adapter.createExpressAccount({ athleteId: ATHLETE, email: EMAIL });

      expect(mocks.accountsCreate).toHaveBeenCalledWith(
        {
          type: 'express',
          country: 'US',
          email: 'ath@example.com',
          business_type: 'individual',
          capabilities: { transfers: { requested: true } },
          settings: { payouts: { schedule: PAYOUT_SCHEDULE } },
          metadata: { athleteId: 'athlete-1' },
        },
        { idempotencyKey: 'connect-account:athlete-1' },
      );
    });

    it('returns a branded snapshot', async () => {
      const snapshot = await adapter.createExpressAccount({ athleteId: ATHLETE, email: EMAIL });

      expect(snapshot).toEqual({
        id: stripeConnectAccountId('acct_123'),
        detailsSubmitted: true,
        payoutsEnabled: false,
        transfersActive: true,
        requirementsDue: ['individual.id_number'],
        disabledReason: 'requirements.past_due',
      });
    });
  });

  describe('when creating an onboarding link', () => {
    beforeEach(() => {
      mocks.accountLinksCreate.mockResolvedValue({ url: 'https://connect.stripe.com/x', expires_at: 1_800_000_000 });
    });

    it('sends the account onboarding request with configured urls', async () => {
      await adapter.createOnboardingLink(stripeConnectAccountId('acct_123'));

      expect(mocks.accountLinksCreate).toHaveBeenCalledWith({
        account: 'acct_123',
        type: 'account_onboarding',
        return_url: 'https://app.example.com/return',
        refresh_url: 'https://app.example.com/refresh',
      });
    });

    it('returns the url and expiry as a date', async () => {
      const link = await adapter.createOnboardingLink(stripeConnectAccountId('acct_123'));

      expect(link).toEqual({ url: 'https://connect.stripe.com/x', expiresAt: new Date(1_800_000_000_000) });
    });
  });

  describe('when creating a customer', () => {
    beforeEach(() => {
      mocks.customersCreate.mockResolvedValue({ id: 'cus_123' });
    });

    it('sends the email and bidder metadata with the idempotency key', async () => {
      await adapter.createCustomer({ bidderId: BIDDER, email: EMAIL });

      expect(mocks.customersCreate).toHaveBeenCalledWith(
        { email: 'ath@example.com', metadata: { bidderId: 'bidder-1' } },
        { idempotencyKey: 'bidder-customer:bidder-1' },
      );
    });

    it('returns the branded customer id', async () => {
      const id = await adapter.createCustomer({ bidderId: BIDDER, email: EMAIL });

      expect(id).toBe(stripeCustomerId('cus_123'));
    });

    describe('when stripe returns a malformed customer id', () => {
      beforeEach(() => {
        mocks.customersCreate.mockResolvedValue({ id: 'xyz_1' });
      });

      it('maps to stripe_unavailable', async () => {
        await expect(adapter.createCustomer({ bidderId: BIDDER, email: EMAIL })).rejects.toBeInstanceOf(
          StripeUnavailableError,
        );
      });

      it('logs the detail', async () => {
        await adapter.createCustomer({ bidderId: BIDDER, email: EMAIL }).catch(() => undefined);

        expect(logError).toHaveBeenCalledWith(expect.stringContaining('malformed customer id'));
      });
    });
  });

  describe('when creating a setup intent', () => {
    const CUSTOMER = stripeCustomerId('cus_123');

    beforeEach(() => {
      mocks.setupIntentsCreate.mockResolvedValue({ id: 'seti_123', client_secret: 'seti_123_secret_abc' });
    });

    it('sends an off-session card-only request for the customer', async () => {
      await adapter.createSetupIntent(CUSTOMER);

      expect(mocks.setupIntentsCreate).toHaveBeenCalledWith({
        customer: 'cus_123',
        usage: 'off_session',
        allowed_payment_method_types: ['card'],
      });
    });

    it('returns the branded id and client secret', async () => {
      const handle = await adapter.createSetupIntent(CUSTOMER);

      expect(handle).toEqual({ id: stripeSetupIntentId('seti_123'), clientSecret: 'seti_123_secret_abc' });
    });

    describe('when stripe returns no client secret', () => {
      beforeEach(() => {
        mocks.setupIntentsCreate.mockResolvedValue({ id: 'seti_123', client_secret: null });
      });

      it('maps to stripe_unavailable', async () => {
        await expect(adapter.createSetupIntent(CUSTOMER)).rejects.toBeInstanceOf(StripeUnavailableError);
      });

      it('logs the setup intent id', async () => {
        await adapter.createSetupIntent(CUSTOMER).catch(() => undefined);

        expect(logError).toHaveBeenCalledWith(expect.stringContaining('seti_123'));
      });
    });

    describe('when stripe returns a malformed setup intent id', () => {
      beforeEach(() => {
        mocks.setupIntentsCreate.mockResolvedValue({ id: 'xyz_1', client_secret: 'secret' });
      });

      it('maps to stripe_unavailable', async () => {
        await expect(adapter.createSetupIntent(CUSTOMER)).rejects.toBeInstanceOf(StripeUnavailableError);
      });

      it('logs the detail', async () => {
        await adapter.createSetupIntent(CUSTOMER).catch(() => undefined);

        expect(logError).toHaveBeenCalledWith(expect.stringContaining('malformed setup intent id'));
      });
    });
  });

  describe('when retrieving a payment method', () => {
    const PAYMENT_METHOD = stripePaymentMethodId('pm_123');

    beforeEach(() => {
      mocks.paymentMethodsRetrieve.mockResolvedValue({
        id: 'pm_123',
        type: 'card',
        customer: 'cus_123',
        card: { brand: 'visa', last4: '4242', exp_month: 8, exp_year: 2030 },
      });
    });

    it('retrieves by id', async () => {
      await adapter.retrievePaymentMethod(PAYMENT_METHOD);

      expect(mocks.paymentMethodsRetrieve).toHaveBeenCalledWith('pm_123');
    });

    it('returns the card display data with a branded id', async () => {
      const snapshot = await adapter.retrievePaymentMethod(PAYMENT_METHOD);

      expect(snapshot).toEqual({
        id: stripePaymentMethodId('pm_123'),
        customerId: stripeCustomerId('cus_123'),
        brand: 'visa',
        last4: '4242',
        expMonth: 8,
        expYear: 2030,
      });
    });

    describe('when the payment method is not attached to a customer', () => {
      beforeEach(() => {
        mocks.paymentMethodsRetrieve.mockResolvedValue({
          id: 'pm_123',
          type: 'card',
          customer: null,
          card: { brand: 'visa', last4: '4242', exp_month: 8, exp_year: 2030 },
        });
      });

      it('returns a null customer id', async () => {
        expect((await adapter.retrievePaymentMethod(PAYMENT_METHOD)).customerId).toBeNull();
      });
    });

    describe('when the customer comes back expanded', () => {
      beforeEach(() => {
        mocks.paymentMethodsRetrieve.mockResolvedValue({
          id: 'pm_123',
          type: 'card',
          customer: { id: 'cus_456' },
          card: { brand: 'visa', last4: '4242', exp_month: 8, exp_year: 2030 },
        });
      });

      it('returns the branded customer id', async () => {
        expect((await adapter.retrievePaymentMethod(PAYMENT_METHOD)).customerId).toBe('cus_456');
      });
    });

    describe('when stripe returns a malformed customer id', () => {
      beforeEach(() => {
        mocks.paymentMethodsRetrieve.mockResolvedValue({
          id: 'pm_123',
          type: 'card',
          customer: 'xyz_1',
          card: { brand: 'visa', last4: '4242', exp_month: 8, exp_year: 2030 },
        });
      });

      it('maps to stripe_unavailable', async () => {
        await expect(adapter.retrievePaymentMethod(PAYMENT_METHOD)).rejects.toBeInstanceOf(StripeUnavailableError);
      });

      it('logs the detail', async () => {
        await adapter.retrievePaymentMethod(PAYMENT_METHOD).catch(() => undefined);

        expect(logError).toHaveBeenCalledWith(expect.stringContaining('malformed customer id'));
      });
    });

    describe('when the payment method is not a card', () => {
      beforeEach(() => {
        mocks.paymentMethodsRetrieve.mockResolvedValue({ id: 'pm_123', type: 'us_bank_account' });
      });

      it('maps to stripe_unavailable', async () => {
        await expect(adapter.retrievePaymentMethod(PAYMENT_METHOD)).rejects.toBeInstanceOf(StripeUnavailableError);
      });

      it('logs the payment method id and type', async () => {
        await adapter.retrievePaymentMethod(PAYMENT_METHOD).catch(() => undefined);

        expect(logError).toHaveBeenCalledWith(expect.stringContaining('pm_123'));
        expect(logError).toHaveBeenCalledWith(expect.stringContaining('us_bank_account'));
      });
    });

    describe('when stripe returns a malformed payment method id', () => {
      beforeEach(() => {
        mocks.paymentMethodsRetrieve.mockResolvedValue({
          id: 'xyz_1',
          type: 'card',
          card: { brand: 'visa', last4: '4242', exp_month: 8, exp_year: 2030 },
        });
      });

      it('maps to stripe_unavailable', async () => {
        await expect(adapter.retrievePaymentMethod(PAYMENT_METHOD)).rejects.toBeInstanceOf(StripeUnavailableError);
      });

      it('logs the detail', async () => {
        await adapter.retrievePaymentMethod(PAYMENT_METHOD).catch(() => undefined);

        expect(logError).toHaveBeenCalledWith(expect.stringContaining('malformed payment method id'));
      });
    });

    describe('when the payment method does not exist', () => {
      beforeEach(() => {
        mocks.paymentMethodsRetrieve.mockRejectedValue(stripeFailure('StripeInvalidRequestError'));
      });

      it('maps to stripe_request_rejected', async () => {
        await expect(adapter.retrievePaymentMethod(PAYMENT_METHOD)).rejects.toBeInstanceOf(StripeRejectedError);
      });
    });
  });

  describe('when retrieving a setup intent', () => {
    const SETUP_INTENT = stripeSetupIntentId('seti_123');

    beforeEach(() => {
      mocks.setupIntentsRetrieve.mockResolvedValue(rawSetupIntent());
    });

    it('retrieves by id', async () => {
      await adapter.retrieveSetupIntent(SETUP_INTENT);

      expect(mocks.setupIntentsRetrieve).toHaveBeenCalledWith('seti_123');
    });

    it('returns a snapshot with branded ids', async () => {
      expect(await adapter.retrieveSetupIntent(SETUP_INTENT)).toEqual({
        id: stripeSetupIntentId('seti_123'),
        clientSecret: 'seti_123_secret_abc',
        status: 'succeeded',
        customerId: stripeCustomerId('cus_123'),
        paymentMethodId: stripePaymentMethodId('pm_123'),
        paymentMethodTypes: ['card'],
      });
    });

    describe('when customer and payment method come back expanded', () => {
      beforeEach(() => {
        mocks.setupIntentsRetrieve.mockResolvedValue(
          rawSetupIntent({ customer: { id: 'cus_456' }, payment_method: { id: 'pm_456' } }),
        );
      });

      it('returns their branded ids', async () => {
        expect(await adapter.retrieveSetupIntent(SETUP_INTENT)).toMatchObject({
          customerId: 'cus_456',
          paymentMethodId: 'pm_456',
        });
      });
    });

    describe('when customer and payment method are null', () => {
      beforeEach(() => {
        mocks.setupIntentsRetrieve.mockResolvedValue(rawSetupIntent({ customer: null, payment_method: null }));
      });

      it('returns null ids', async () => {
        expect(await adapter.retrieveSetupIntent(SETUP_INTENT)).toMatchObject({
          customerId: null,
          paymentMethodId: null,
        });
      });
    });

    describe('when stripe returns no client secret', () => {
      beforeEach(() => {
        mocks.setupIntentsRetrieve.mockResolvedValue(rawSetupIntent({ client_secret: null }));
      });

      it('maps to stripe_unavailable', async () => {
        await expect(adapter.retrieveSetupIntent(SETUP_INTENT)).rejects.toBeInstanceOf(StripeUnavailableError);
      });

      it('logs the setup intent id', async () => {
        await adapter.retrieveSetupIntent(SETUP_INTENT).catch(() => undefined);

        expect(logError).toHaveBeenCalledWith(expect.stringContaining('seti_123'));
      });
    });

    describe('when stripe returns a malformed setup intent id', () => {
      beforeEach(() => {
        mocks.setupIntentsRetrieve.mockResolvedValue(rawSetupIntent({ id: 'xyz_1' }));
      });

      it('maps to stripe_unavailable', async () => {
        await expect(adapter.retrieveSetupIntent(SETUP_INTENT)).rejects.toBeInstanceOf(StripeUnavailableError);
      });

      it('never logs the client secret', async () => {
        await adapter.retrieveSetupIntent(SETUP_INTENT).catch(() => undefined);

        expect(logError).toHaveBeenCalledWith(expect.stringContaining('malformed setup intent id'));
        expect(JSON.stringify(logError.mock.calls)).not.toContain('secret_abc');
      });
    });

    describe('when stripe returns a malformed customer id', () => {
      beforeEach(() => {
        mocks.setupIntentsRetrieve.mockResolvedValue(rawSetupIntent({ customer: 'xyz_1' }));
      });

      it('maps to stripe_unavailable', async () => {
        await expect(adapter.retrieveSetupIntent(SETUP_INTENT)).rejects.toBeInstanceOf(StripeUnavailableError);
      });
    });

    describe('when stripe returns a malformed payment method id', () => {
      beforeEach(() => {
        mocks.setupIntentsRetrieve.mockResolvedValue(rawSetupIntent({ payment_method: 'card_1' }));
      });

      it('maps to stripe_unavailable', async () => {
        await expect(adapter.retrieveSetupIntent(SETUP_INTENT)).rejects.toBeInstanceOf(StripeUnavailableError);
      });

      it('never logs the client secret', async () => {
        await adapter.retrieveSetupIntent(SETUP_INTENT).catch(() => undefined);

        expect(logError).toHaveBeenCalledWith(expect.stringContaining('malformed payment method id'));
        expect(JSON.stringify(logError.mock.calls)).not.toContain('secret_abc');
      });
    });

    describe('when stripe returns an unknown status', () => {
      beforeEach(() => {
        mocks.setupIntentsRetrieve.mockResolvedValue(rawSetupIntent({ status: 'requires_capture' }));
      });

      it('maps to stripe_unavailable', async () => {
        await expect(adapter.retrieveSetupIntent(SETUP_INTENT)).rejects.toBeInstanceOf(StripeUnavailableError);
      });

      it('logs the setup intent id and status', async () => {
        await adapter.retrieveSetupIntent(SETUP_INTENT).catch(() => undefined);

        expect(logError).toHaveBeenCalledWith(expect.stringContaining('seti_123'));
        expect(logError).toHaveBeenCalledWith(expect.stringContaining('requires_capture'));
      });
    });

    describe('when the setup intent does not exist', () => {
      beforeEach(() => {
        mocks.setupIntentsRetrieve.mockRejectedValue(stripeFailure('StripeInvalidRequestError'));
      });

      it('maps to stripe_request_rejected', async () => {
        await expect(adapter.retrieveSetupIntent(SETUP_INTENT)).rejects.toBeInstanceOf(StripeRejectedError);
      });
    });
  });

  describe('when retrieving a recovery intent', () => {
    const PAYMENT_INTENT = stripePaymentIntentId('pi_9');

    function rawIntent(overrides: Record<string, unknown> = {}): Record<string, unknown> {
      return {
        id: 'pi_9',
        status: 'requires_action',
        client_secret: 'pi_9_secret_abc',
        payment_method: 'pm_9',
        ...overrides,
      };
    }

    beforeEach(() => {
      mocks.paymentIntentsRetrieve.mockResolvedValue(rawIntent());
    });

    it('retrieves by id', async () => {
      await adapter.retrieveRecoveryIntent(PAYMENT_INTENT);

      expect(mocks.paymentIntentsRetrieve).toHaveBeenCalledWith('pi_9');
    });

    it('returns the branded intent with its client secret', async () => {
      await expect(adapter.retrieveRecoveryIntent(PAYMENT_INTENT)).resolves.toEqual({
        id: stripePaymentIntentId('pi_9'),
        status: 'confirmable',
        clientSecret: 'pi_9_secret_abc',
        paymentMethodId: stripePaymentMethodId('pm_9'),
      });
    });

    describe.each([
      ['succeeded', 'succeeded'],
      ['processing', 'processing'],
      ['canceled', 'canceled'],
      ['requires_payment_method', 'confirmable'],
      ['requires_action', 'confirmable'],
      ['requires_confirmation', 'confirmable'],
    ])('when the status is %s', (status, expected) => {
      beforeEach(() => {
        mocks.paymentIntentsRetrieve.mockResolvedValue(rawIntent({ status }));
      });

      it(`maps to ${expected}`, async () => {
        await expect(adapter.retrieveRecoveryIntent(PAYMENT_INTENT)).resolves.toMatchObject({ status: expected });
      });
    });

    describe.each([['requires_capture'], ['requires_something_new']])('when the status is %s', (status) => {
      beforeEach(() => {
        mocks.paymentIntentsRetrieve.mockResolvedValue(rawIntent({ status }));
      });

      it('throws stripe_unavailable', async () => {
        await expect(adapter.retrieveRecoveryIntent(PAYMENT_INTENT)).rejects.toBeInstanceOf(StripeUnavailableError);
      });

      it('logs at error level', async () => {
        await adapter.retrieveRecoveryIntent(PAYMENT_INTENT).catch(() => undefined);

        expect(logError).toHaveBeenCalledWith(expect.stringContaining(status));
      });
    });

    describe('when the payment method comes back expanded', () => {
      beforeEach(() => {
        mocks.paymentIntentsRetrieve.mockResolvedValue(rawIntent({ payment_method: { id: 'pm_10' } }));
      });

      it('returns its branded id', async () => {
        await expect(adapter.retrieveRecoveryIntent(PAYMENT_INTENT)).resolves.toMatchObject({
          paymentMethodId: 'pm_10',
        });
      });
    });

    describe('when the payment method is null', () => {
      beforeEach(() => {
        mocks.paymentIntentsRetrieve.mockResolvedValue(rawIntent({ payment_method: null }));
      });

      it('returns a null payment method id', async () => {
        await expect(adapter.retrieveRecoveryIntent(PAYMENT_INTENT)).resolves.toMatchObject({
          paymentMethodId: null,
        });
      });
    });

    describe('when the client secret is missing', () => {
      beforeEach(() => {
        mocks.paymentIntentsRetrieve.mockResolvedValue(rawIntent({ client_secret: null }));
      });

      it('throws stripe_unavailable', async () => {
        await expect(adapter.retrieveRecoveryIntent(PAYMENT_INTENT)).rejects.toBeInstanceOf(StripeUnavailableError);
      });
    });

    describe('when the intent id is malformed', () => {
      beforeEach(() => {
        mocks.paymentIntentsRetrieve.mockResolvedValue(rawIntent({ id: 'not-an-intent' }));
      });

      it('throws stripe_unavailable', async () => {
        await expect(adapter.retrieveRecoveryIntent(PAYMENT_INTENT)).rejects.toBeInstanceOf(StripeUnavailableError);
      });
    });

    describe('when the payment method id is malformed', () => {
      beforeEach(() => {
        mocks.paymentIntentsRetrieve.mockResolvedValue(rawIntent({ payment_method: 'not-a-method' }));
      });

      it('throws stripe_unavailable', async () => {
        await expect(adapter.retrieveRecoveryIntent(PAYMENT_INTENT)).rejects.toBeInstanceOf(StripeUnavailableError);
      });
    });

    describe('when the call succeeds', () => {
      it('never logs the client secret', async () => {
        await adapter.retrieveRecoveryIntent(PAYMENT_INTENT);

        const logged = [logError, logWarn, logLog].flatMap((spy) => spy.mock.calls.flat().map((arg) => String(arg)));

        expect(logged.join(' ')).not.toContain('pi_9_secret_abc');
      });
    });

    describe('when the secret is on an unusable intent', () => {
      beforeEach(() => {
        mocks.paymentIntentsRetrieve.mockResolvedValue(rawIntent({ status: 'requires_capture' }));
      });

      it('never logs the client secret', async () => {
        await adapter.retrieveRecoveryIntent(PAYMENT_INTENT).catch(() => undefined);

        expect(
          logError.mock.calls
            .flat()
            .map((arg) => String(arg))
            .join(' '),
        ).not.toContain('pi_9_secret_abc');
      });
    });
  });

  describe('when retrieving an account', () => {
    describe('when the account has no requirements or capabilities', () => {
      beforeEach(() => {
        mocks.accountsRetrieve.mockResolvedValue(
          rawAccount({ capabilities: undefined, requirements: undefined, payouts_enabled: true }),
        );
      });

      it('returns safe defaults', async () => {
        const snapshot = await adapter.retrieveAccount(stripeConnectAccountId('acct_123'));

        expect(snapshot).toEqual({
          id: 'acct_123',
          detailsSubmitted: true,
          payoutsEnabled: true,
          transfersActive: false,
          requirementsDue: [],
          disabledReason: null,
        });
      });
    });

    describe('when stripe returns a malformed account id', () => {
      beforeEach(() => {
        mocks.accountsRetrieve.mockResolvedValue(rawAccount({ id: 'bogus' }));
      });

      it('maps to stripe_unavailable', async () => {
        await expect(adapter.retrieveAccount(stripeConnectAccountId('acct_123'))).rejects.toBeInstanceOf(
          StripeUnavailableError,
        );
      });

      it('logs the detail', async () => {
        await adapter.retrieveAccount(stripeConnectAccountId('acct_123')).catch(() => undefined);

        expect(logError).toHaveBeenCalledWith(expect.stringContaining('stripe_connect_account_id_invalid'));
      });
    });
  });

  describe('when constructing a webhook event', () => {
    const body = Buffer.from('{}');

    beforeEach(() => {
      mocks.constructEvent.mockReturnValue({
        id: 'evt_1',
        type: 'account.updated',
        created: 1_800_000_000,
        account: 'acct_123',
        livemode: false,
        api_version: STRIPE_API_VERSION,
        data: { object: { id: 'acct_123' } },
      });
    });

    describe('when the channel is platform', () => {
      it('verifies with the platform secret', () => {
        adapter.constructWebhookEvent(body, 'sig', 'platform');

        expect(mocks.constructEvent).toHaveBeenCalledWith(body, 'sig', 'whsec_platform');
      });
    });

    describe('when the channel is connect', () => {
      it('verifies with the connect secret', () => {
        adapter.constructWebhookEvent(body, 'sig', 'connect');

        expect(mocks.constructEvent).toHaveBeenCalledWith(body, 'sig', 'whsec_connect');
      });

      it('returns the narrow event', () => {
        expect(adapter.constructWebhookEvent(body, 'sig', 'connect')).toEqual({
          id: 'evt_1',
          type: 'account.updated',
          created: new Date(1_800_000_000_000),
          accountId: 'acct_123',
          livemode: false,
          apiVersion: STRIPE_API_VERSION,
          data: { id: 'acct_123' },
        });
      });

      describe('when the event is live with no api version', () => {
        beforeEach(() => {
          mocks.constructEvent.mockReturnValue({
            id: 'evt_5',
            type: 'account.updated',
            created: 1_800_000_000,
            account: 'acct_123',
            livemode: true,
            api_version: null,
            data: { object: {} },
          });
        });

        it('maps livemode and a null api version', () => {
          expect(adapter.constructWebhookEvent(body, 'sig', 'connect')).toMatchObject({
            livemode: true,
            apiVersion: null,
          });
        });
      });
    });

    describe('when the event has no account', () => {
      beforeEach(() => {
        mocks.constructEvent.mockReturnValue({
          id: 'evt_2',
          type: 'payment_intent.created',
          created: 1_800_000_000,
          data: { object: {} },
        });
      });

      it('returns a null account id', () => {
        expect(adapter.constructWebhookEvent(body, 'sig', 'platform').accountId).toBeNull();
      });
    });

    describe('when the channel is connect and the event has no account', () => {
      beforeEach(() => {
        mocks.constructEvent.mockReturnValue({
          id: 'evt_3',
          type: 'account.updated',
          created: 1_800_000_000,
          data: { object: {} },
        });
      });

      it('maps to stripe_unavailable', () => {
        expect(() => adapter.constructWebhookEvent(body, 'sig', 'connect')).toThrow(StripeUnavailableError);
      });
    });

    describe('when the event carries a malformed account id', () => {
      beforeEach(() => {
        mocks.constructEvent.mockReturnValue({
          id: 'evt_4',
          type: 'account.updated',
          created: 1_800_000_000,
          account: 'bogus',
          data: { object: {} },
        });
      });

      it('maps to stripe_unavailable', () => {
        expect(() => adapter.constructWebhookEvent(body, 'sig', 'connect')).toThrow(StripeUnavailableError);
      });
    });

    describe('when the signature is invalid', () => {
      beforeEach(() => {
        mocks.constructEvent.mockImplementation(() => {
          throw stripeFailure('StripeSignatureVerificationError', 'No signatures found');
        });
      });

      it('throws stripe_signature_invalid', () => {
        expect(() => adapter.constructWebhookEvent(body, 'bad', 'platform')).toThrow(
          expect.objectContaining({ code: 'stripe_signature_invalid' }),
        );
      });

      it('throws a bad-request domain error', () => {
        expect(() => adapter.constructWebhookEvent(body, 'bad', 'platform')).toThrow(InvalidValueError);
      });
    });
  });

  describe('when authorizing a hold', () => {
    const input = {
      customerId: stripeCustomerId('cus_1'),
      paymentMethodId: stripePaymentMethodId('pm_1'),
      amountCents: cents(5_500),
      auctionId: auctionId('auction-1'),
      bidderId: BIDDER,
      attemptId: 'attempt-1',
    };

    describe('when the card authorizes', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockResolvedValue(capturable());
      });

      it('creates a confirmed off-session manual-capture card intent', async () => {
        await adapter.authorizeHold(input);

        expect(mocks.paymentIntentsCreate).toHaveBeenCalledWith(
          {
            amount: 5_500,
            currency: 'usd',
            customer: 'cus_1',
            payment_method: 'pm_1',
            allowed_payment_method_types: ['card'],
            capture_method: 'manual',
            confirm: true,
            off_session: true,
            expand: ['latest_charge'],
            metadata: { auctionId: 'auction-1', bidderId: 'bidder-1', attemptId: 'attempt-1' },
          },
          { idempotencyKey: 'bid-hold:attempt-1' },
        );
      });

      it('returns the branded intent id and capture deadline', async () => {
        await expect(adapter.authorizeHold(input)).resolves.toEqual({
          outcome: 'authorized',
          paymentIntentId: stripePaymentIntentId('pi_1'),
          captureBefore: new Date(1_764_000_000_000),
        });
      });
    });

    describe('when the charge has no capture deadline', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockResolvedValue(capturable({ latest_charge: 'ch_1' }));
      });

      it('returns a null capture deadline', async () => {
        await expect(adapter.authorizeHold(input)).resolves.toMatchObject({ captureBefore: null });
      });
    });

    describe('when the expanded charge has no capture_before', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockResolvedValue(
          capturable({ latest_charge: { payment_method_details: { card: {} } } }),
        );
      });

      it('returns a null capture deadline', async () => {
        await expect(adapter.authorizeHold(input)).resolves.toMatchObject({ captureBefore: null });
      });
    });

    describe('when the intent needs customer action', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockResolvedValue(capturable({ status: 'requires_action' }));
        mocks.paymentIntentsCancel.mockResolvedValue({ id: 'pi_1', status: 'canceled' });
      });

      it('cancels the intent', async () => {
        await adapter.authorizeHold(input);

        expect(mocks.paymentIntentsCancel).toHaveBeenCalledWith('pi_1');
      });

      it('reports a decline with the status as reason', async () => {
        await expect(adapter.authorizeHold(input)).resolves.toEqual({
          outcome: 'declined',
          reason: 'requires_action',
        });
      });

      describe('when the cancel fails', () => {
        beforeEach(() => {
          mocks.paymentIntentsCancel.mockRejectedValue(stripeFailure('StripeConnectionError'));
        });

        it('still reports a decline', async () => {
          await expect(adapter.authorizeHold(input)).resolves.toEqual({
            outcome: 'declined',
            reason: 'requires_action',
          });
        });

        it('logs the intent id at error level', async () => {
          await adapter.authorizeHold(input);

          expect(logError).toHaveBeenCalledWith(expect.stringContaining('pi_1'));
        });
      });
    });

    describe('when the card is declined', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockRejectedValue(
          stripeFailureWith('StripeCardError', { code: 'card_declined', decline_code: 'insufficient_funds' }),
        );
      });

      it('reports a decline with the decline code as reason', async () => {
        await expect(adapter.authorizeHold(input)).resolves.toEqual({
          outcome: 'declined',
          reason: 'insufficient_funds',
        });
      });
    });

    describe('when the payment method is rejected', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockRejectedValue(
          stripeFailureWith('StripeInvalidRequestError', { code: 'resource_missing', param: 'payment_method' }),
        );
      });

      it('reports the payment method as unusable', async () => {
        await expect(adapter.authorizeHold(input)).resolves.toEqual({
          outcome: 'payment_method_unusable',
          reason: 'resource_missing',
        });
      });
    });

    describe('when the customer is missing', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockRejectedValue(
          stripeFailureWith('StripeInvalidRequestError', { code: 'resource_missing', param: 'customer' }),
        );
      });

      it('throws stripe_request_rejected', async () => {
        await expect(adapter.authorizeHold(input)).rejects.toBeInstanceOf(StripeRejectedError);
      });
    });

    describe('when another invalid request error occurs', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockRejectedValue(
          stripeFailureWith('StripeInvalidRequestError', { code: 'parameter_invalid_integer', param: 'amount' }),
        );
      });

      it('throws stripe_request_rejected', async () => {
        await expect(adapter.authorizeHold(input)).rejects.toBeInstanceOf(StripeRejectedError);
      });
    });

    describe('when the api key is wrong', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockRejectedValue(stripeFailure('StripeAuthenticationError'));
      });

      it('throws stripe_misconfigured', async () => {
        await expect(adapter.authorizeHold(input)).rejects.toBeInstanceOf(StripeMisconfiguredError);
      });
    });

    describe('when stripe returns a malformed intent id', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockResolvedValue(capturable({ id: 'ch_wrong' }));
      });

      it('throws stripe_unavailable', async () => {
        await expect(adapter.authorizeHold(input)).rejects.toBeInstanceOf(StripeUnavailableError);
      });
    });
  });

  describe('when canceling a hold', () => {
    const intentId = stripePaymentIntentId('pi_1');

    describe('when stripe cancels it', () => {
      beforeEach(() => {
        mocks.paymentIntentsCancel.mockResolvedValue({ id: 'pi_1', status: 'canceled' });
      });

      it('resolves', async () => {
        await expect(adapter.cancelHold(intentId)).resolves.toBeUndefined();
        expect(mocks.paymentIntentsCancel).toHaveBeenCalledWith('pi_1');
      });
    });

    describe('when the intent is already canceled', () => {
      beforeEach(() => {
        mocks.paymentIntentsCancel.mockRejectedValue(
          stripeFailureWith('StripeInvalidRequestError', { code: 'payment_intent_unexpected_state' }),
        );
        mocks.paymentIntentsRetrieve.mockResolvedValue({ id: 'pi_1', status: 'canceled' });
      });

      it('resolves', async () => {
        await expect(adapter.cancelHold(intentId)).resolves.toBeUndefined();
      });
    });

    describe('when the intent was captured', () => {
      beforeEach(() => {
        mocks.paymentIntentsCancel.mockRejectedValue(
          stripeFailureWith('StripeInvalidRequestError', { code: 'payment_intent_unexpected_state' }),
        );
        mocks.paymentIntentsRetrieve.mockResolvedValue({ id: 'pi_1', status: 'succeeded' });
      });

      it('throws stripe_unavailable', async () => {
        await expect(adapter.cancelHold(intentId)).rejects.toBeInstanceOf(StripeUnavailableError);
      });

      it('logs the status', async () => {
        await adapter.cancelHold(intentId).catch(() => undefined);

        expect(logError).toHaveBeenCalledWith(expect.stringContaining('succeeded'));
      });
    });

    describe('when stripe is down', () => {
      beforeEach(() => {
        mocks.paymentIntentsCancel.mockRejectedValue(stripeFailure('StripeConnectionError'));
      });

      it('throws stripe_unavailable without retrieving', async () => {
        await expect(adapter.cancelHold(intentId)).rejects.toBeInstanceOf(StripeUnavailableError);
        expect(mocks.paymentIntentsRetrieve).not.toHaveBeenCalled();
      });
    });
  });

  describe.each([
    [
      'createExpressAccount',
      mocks.accountsCreate,
      (adapter: StripeAdapter): Promise<unknown> => adapter.createExpressAccount({ athleteId: ATHLETE, email: EMAIL }),
    ],
    [
      'createOnboardingLink',
      mocks.accountLinksCreate,
      (adapter: StripeAdapter): Promise<unknown> => adapter.createOnboardingLink(stripeConnectAccountId('acct_123')),
    ],
    [
      'retrieveAccount',
      mocks.accountsRetrieve,
      (adapter: StripeAdapter): Promise<unknown> => adapter.retrieveAccount(stripeConnectAccountId('acct_123')),
    ],
    [
      'createCustomer',
      mocks.customersCreate,
      (adapter: StripeAdapter): Promise<unknown> => adapter.createCustomer({ bidderId: BIDDER, email: EMAIL }),
    ],
    [
      'createSetupIntent',
      mocks.setupIntentsCreate,
      (adapter: StripeAdapter): Promise<unknown> => adapter.createSetupIntent(stripeCustomerId('cus_123')),
    ],
    [
      'retrievePaymentMethod',
      mocks.paymentMethodsRetrieve,
      (adapter: StripeAdapter): Promise<unknown> => adapter.retrievePaymentMethod(stripePaymentMethodId('pm_123')),
    ],
    [
      'retrieveRecoveryIntent',
      mocks.paymentIntentsRetrieve,
      (adapter: StripeAdapter): Promise<unknown> => adapter.retrieveRecoveryIntent(stripePaymentIntentId('pi_123')),
    ],
    [
      'retrieveSetupIntent',
      mocks.setupIntentsRetrieve,
      (adapter: StripeAdapter): Promise<unknown> => adapter.retrieveSetupIntent(stripeSetupIntentId('seti_123')),
    ],
  ])('%s error mapping', (_name, sdkMethod, invoke) => {
    describe.each([['StripeConnectionError'], ['StripeAPIError'], ['StripeRateLimitError']])(
      'when stripe fails with %s',
      (type) => {
        beforeEach(() => {
          sdkMethod.mockRejectedValue(stripeFailure(type));
        });

        it('maps to stripe_unavailable', async () => {
          await expect(invoke(adapter)).rejects.toBeInstanceOf(StripeUnavailableError);
        });
      },
    );

    describe.each([['StripeAuthenticationError'], ['StripePermissionError']])('when stripe fails with %s', (type) => {
      beforeEach(() => {
        sdkMethod.mockRejectedValue(stripeFailure(type, 'invalid api key'));
      });

      it('maps to stripe_misconfigured', async () => {
        await expect(invoke(adapter)).rejects.toBeInstanceOf(StripeMisconfiguredError);
      });

      it('logs at error level', async () => {
        await invoke(adapter).catch(() => undefined);

        expect(logError).toHaveBeenCalledWith(expect.stringContaining('invalid api key'));
      });
    });

    describe.each([['StripeCardError'], ['StripeInvalidRequestError']])('when stripe fails with %s', (type) => {
      beforeEach(() => {
        sdkMethod.mockRejectedValue(stripeFailure(type));
      });

      it('maps to stripe_request_rejected', async () => {
        await expect(invoke(adapter)).rejects.toBeInstanceOf(StripeRejectedError);
      });
    });

    describe('when stripe fails with StripeIdempotencyError', () => {
      beforeEach(() => {
        sdkMethod.mockRejectedValue(stripeFailure('StripeIdempotencyError'));
      });

      it('maps to stripe_idempotency_conflict', async () => {
        await expect(invoke(adapter)).rejects.toBeInstanceOf(StripeIdempotencyConflictError);
      });

      it('is not a plain rejected error', async () => {
        await expect(invoke(adapter)).rejects.not.toBeInstanceOf(StripeRejectedError);
      });
    });

    describe('when a non-stripe error is thrown', () => {
      beforeEach(() => {
        sdkMethod.mockRejectedValue(new Error('boom'));
      });

      it('maps to stripe_unavailable', async () => {
        await expect(invoke(adapter)).rejects.toBeInstanceOf(StripeUnavailableError);
      });
    });
  });

  describe('when capturing a hold', () => {
    const paymentIntentId = stripePaymentIntentId('pi_1');
    const amountCents = cents(5_500);

    describe('when stripe captures it', () => {
      beforeEach(() => {
        mocks.paymentIntentsCapture.mockResolvedValue({ id: 'pi_1', status: 'succeeded' });
      });

      it('captures the full amount with a per-intent idempotency key', async () => {
        await adapter.captureHold(paymentIntentId, amountCents);

        expect(mocks.paymentIntentsCapture).toHaveBeenCalledWith(
          'pi_1',
          { amount_to_capture: 5_500 },
          { idempotencyKey: 'close-capture:pi_1' },
        );
      });

      it('reports captured', async () => {
        await expect(adapter.captureHold(paymentIntentId, amountCents)).resolves.toEqual({ outcome: 'captured' });
      });
    });

    describe('when the capture returns a non-succeeded intent', () => {
      beforeEach(() => {
        mocks.paymentIntentsCapture.mockResolvedValue({ id: 'pi_1', status: 'processing' });
      });

      it('throws stripe_unavailable', async () => {
        await expect(adapter.captureHold(paymentIntentId, amountCents)).rejects.toBeInstanceOf(StripeUnavailableError);
      });
    });

    describe('when the intent is in an unexpected state', () => {
      beforeEach(() => {
        mocks.paymentIntentsCapture.mockRejectedValue(
          stripeFailureWith('StripeInvalidRequestError', { code: 'payment_intent_unexpected_state' }),
        );
      });

      describe('when it was already captured', () => {
        beforeEach(() => {
          mocks.paymentIntentsRetrieve.mockResolvedValue({ id: 'pi_1', status: 'succeeded' });
        });

        it('reports captured', async () => {
          await expect(adapter.captureHold(paymentIntentId, amountCents)).resolves.toEqual({ outcome: 'captured' });
        });
      });

      describe('when it was canceled', () => {
        beforeEach(() => {
          mocks.paymentIntentsRetrieve.mockResolvedValue({ id: 'pi_1', status: 'canceled' });
        });

        it('reports the hold unavailable with the stripe code', async () => {
          await expect(adapter.captureHold(paymentIntentId, amountCents)).resolves.toEqual({
            outcome: 'hold_unavailable',
            reason: 'payment_intent_unexpected_state',
          });
        });
      });

      describe('when it still awaits capture', () => {
        beforeEach(() => {
          mocks.paymentIntentsRetrieve.mockResolvedValue({ id: 'pi_1', status: 'requires_capture' });
        });

        it('throws stripe_unavailable', async () => {
          await expect(adapter.captureHold(paymentIntentId, amountCents)).rejects.toBeInstanceOf(
            StripeUnavailableError,
          );
        });

        it('logs the intent and status at error level', async () => {
          await adapter.captureHold(paymentIntentId, amountCents).catch(() => undefined);

          expect(logError).toHaveBeenCalledWith(expect.stringContaining('pi_1'));
          expect(logError).toHaveBeenCalledWith(expect.stringContaining('requires_capture'));
        });
      });

      describe('when it is in any other status', () => {
        beforeEach(() => {
          mocks.paymentIntentsRetrieve.mockResolvedValue({ id: 'pi_1', status: 'processing' });
        });

        it('throws stripe_unavailable', async () => {
          await expect(adapter.captureHold(paymentIntentId, amountCents)).rejects.toBeInstanceOf(
            StripeUnavailableError,
          );
        });

        it('logs the intent and status at error level', async () => {
          await adapter.captureHold(paymentIntentId, amountCents).catch(() => undefined);

          expect(logError).toHaveBeenCalledWith(expect.stringContaining('pi_1'));
          expect(logError).toHaveBeenCalledWith(expect.stringContaining('processing'));
        });
      });
    });

    describe('when the authorization expired', () => {
      beforeEach(() => {
        mocks.paymentIntentsCapture.mockRejectedValue(
          stripeFailureWith('StripeInvalidRequestError', { code: 'charge_expired_for_capture' }),
        );
        mocks.paymentIntentsRetrieve.mockResolvedValue({ id: 'pi_1', status: 'requires_capture' });
      });

      it('reports the hold unavailable', async () => {
        await expect(adapter.captureHold(paymentIntentId, amountCents)).resolves.toEqual({
          outcome: 'hold_unavailable',
          reason: 'charge_expired_for_capture',
        });
      });
    });

    describe('when stripe refuses the capture with a card error', () => {
      describe('when it carries a decline code', () => {
        beforeEach(() => {
          mocks.paymentIntentsCapture.mockRejectedValue(
            stripeFailureWith('StripeCardError', { code: 'card_declined', decline_code: 'expired_card' }),
          );
        });

        it('reports the hold unavailable with the decline code', async () => {
          await expect(adapter.captureHold(paymentIntentId, amountCents)).resolves.toEqual({
            outcome: 'hold_unavailable',
            reason: 'expired_card',
          });
        });

        it('does not retrieve the intent', async () => {
          await adapter.captureHold(paymentIntentId, amountCents);

          expect(mocks.paymentIntentsRetrieve).not.toHaveBeenCalled();
        });
      });

      describe('when it carries only a code', () => {
        beforeEach(() => {
          mocks.paymentIntentsCapture.mockRejectedValue(
            stripeFailureWith('StripeCardError', { code: 'card_declined' }),
          );
        });

        it('reports the hold unavailable with the code', async () => {
          await expect(adapter.captureHold(paymentIntentId, amountCents)).resolves.toEqual({
            outcome: 'hold_unavailable',
            reason: 'card_declined',
          });
        });
      });
    });

    describe('when stripe is unreachable', () => {
      beforeEach(() => {
        mocks.paymentIntentsCapture.mockRejectedValue(stripeFailure('StripeConnectionError'));
      });

      it('throws stripe_unavailable', async () => {
        await expect(adapter.captureHold(paymentIntentId, amountCents)).rejects.toBeInstanceOf(StripeUnavailableError);
      });

      it('does not retrieve the intent', async () => {
        await adapter.captureHold(paymentIntentId, amountCents).catch(() => undefined);

        expect(mocks.paymentIntentsRetrieve).not.toHaveBeenCalled();
      });
    });

    describe('when the api key is rejected', () => {
      beforeEach(() => {
        mocks.paymentIntentsCapture.mockRejectedValue(stripeFailure('StripeAuthenticationError'));
      });

      it('throws stripe_misconfigured', async () => {
        await expect(adapter.captureHold(paymentIntentId, amountCents)).rejects.toBeInstanceOf(
          StripeMisconfiguredError,
        );
      });
    });
  });

  describe('when charging a saved card', () => {
    const input = {
      customerId: stripeCustomerId('cus_1'),
      paymentMethodId: stripePaymentMethodId('pm_1'),
      amountCents: cents(5_500),
      auctionId: auctionId('auction-1'),
      bidId: 'bid-1' as BidId,
      bidderId: BIDDER,
    };

    describe('when the charge succeeds', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockResolvedValue({ id: 'pi_2', status: 'succeeded' });
      });

      it('creates a confirmed off-session automatic-capture card intent keyed by bid', async () => {
        await adapter.chargeSavedCard(input);

        expect(mocks.paymentIntentsCreate).toHaveBeenCalledWith(
          {
            amount: 5_500,
            currency: 'usd',
            customer: 'cus_1',
            payment_method: 'pm_1',
            allowed_payment_method_types: ['card'],
            confirm: true,
            off_session: true,
            metadata: {
              auctionId: 'auction-1',
              bidId: 'bid-1',
              bidderId: 'bidder-1',
              purpose: 'auction_close_charge',
            },
          },
          { idempotencyKey: 'close-charge:bid-1' },
        );
      });

      it('returns the branded intent id', async () => {
        await expect(adapter.chargeSavedCard(input)).resolves.toEqual({
          outcome: 'charged',
          paymentIntentId: stripePaymentIntentId('pi_2'),
        });
      });
    });

    describe('when the call returns status requires_action', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockResolvedValue({ id: 'pi_2', status: 'requires_action' });
      });

      it('reports authentication_required with the intent id', async () => {
        await expect(adapter.chargeSavedCard(input)).resolves.toEqual({
          outcome: 'authentication_required',
          paymentIntentId: stripePaymentIntentId('pi_2'),
        });
      });

      it('does not cancel the intent', async () => {
        await adapter.chargeSavedCard(input);

        expect(mocks.paymentIntentsCancel).not.toHaveBeenCalled();
      });
    });

    describe('when the call returns processing', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockResolvedValue({ id: 'pi_2', status: 'processing' });
      });

      it('reports the charge as processing', async () => {
        await expect(adapter.chargeSavedCard(input)).resolves.toEqual({
          outcome: 'processing',
          paymentIntentId: stripePaymentIntentId('pi_2'),
        });
      });

      it('does not cancel the intent', async () => {
        await adapter.chargeSavedCard(input);

        expect(mocks.paymentIntentsCancel).not.toHaveBeenCalled();
      });
    });

    describe('when the call returns another unfinished status', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockResolvedValue({ id: 'pi_2', status: 'requires_confirmation' });
        mocks.paymentIntentsCancel.mockResolvedValue({ id: 'pi_2', status: 'canceled' });
      });

      it('cancels the intent', async () => {
        await adapter.chargeSavedCard(input);

        expect(mocks.paymentIntentsCancel).toHaveBeenCalledWith('pi_2');
      });

      it('reports a decline with the status as reason', async () => {
        await expect(adapter.chargeSavedCard(input)).resolves.toEqual({
          outcome: 'declined',
          paymentIntentId: stripePaymentIntentId('pi_2'),
          reason: 'requires_confirmation',
        });
      });

      describe('when the cancel fails', () => {
        beforeEach(() => {
          mocks.paymentIntentsCancel.mockRejectedValue(stripeFailure('StripeConnectionError'));
        });

        it('still reports a decline', async () => {
          await expect(adapter.chargeSavedCard(input)).resolves.toMatchObject({ outcome: 'declined' });
        });
      });
    });

    describe('when the card is declined with an intent', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockRejectedValue(
          Object.assign(
            stripeFailureWith('StripeCardError', { code: 'card_declined', decline_code: 'insufficient_funds' }),
            { payment_intent: { id: 'pi_3', status: 'requires_payment_method' } },
          ),
        );
      });

      it('reports the decline code and the failed intent', async () => {
        await expect(adapter.chargeSavedCard(input)).resolves.toEqual({
          outcome: 'declined',
          paymentIntentId: stripePaymentIntentId('pi_3'),
          reason: 'insufficient_funds',
        });
      });
    });

    describe('when stripe answers authentication_required', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockRejectedValue(
          Object.assign(stripeFailureWith('StripeCardError', { code: 'authentication_required' }), {
            payment_intent: { id: 'pi_4', status: 'requires_action' },
          }),
        );
      });

      it('reports authentication_required with the intent id', async () => {
        await expect(adapter.chargeSavedCard(input)).resolves.toEqual({
          outcome: 'authentication_required',
          paymentIntentId: stripePaymentIntentId('pi_4'),
        });
      });

      it('does not cancel the intent', async () => {
        await adapter.chargeSavedCard(input);

        expect(mocks.paymentIntentsCancel).not.toHaveBeenCalled();
      });
    });

    describe('when only the decline code is authentication_required', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockRejectedValue(
          Object.assign(
            stripeFailureWith('StripeCardError', { code: 'card_declined', decline_code: 'authentication_required' }),
            { payment_intent: { id: 'pi_5' } },
          ),
        );
      });

      it('reports authentication_required with the intent id', async () => {
        await expect(adapter.chargeSavedCard(input)).resolves.toEqual({
          outcome: 'authentication_required',
          paymentIntentId: stripePaymentIntentId('pi_5'),
        });
      });
    });

    describe('when authentication_required carries no payment intent id', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockRejectedValue(
          stripeFailureWith('StripeCardError', { code: 'authentication_required' }),
        );
      });

      it('reports a decline without an intent', async () => {
        await expect(adapter.chargeSavedCard(input)).resolves.toEqual({
          outcome: 'declined',
          paymentIntentId: null,
          reason: 'authentication_required',
        });
      });
    });

    describe('when the error carries a malformed intent id', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockRejectedValue(
          Object.assign(stripeFailureWith('StripeCardError', { code: 'card_declined' }), {
            payment_intent: { id: 'not-an-intent' },
          }),
        );
      });

      it('reports a decline without an intent', async () => {
        await expect(adapter.chargeSavedCard(input)).resolves.toMatchObject({
          outcome: 'declined',
          paymentIntentId: null,
        });
      });
    });

    describe('when the payment method is rejected', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockRejectedValue(
          stripeFailureWith('StripeInvalidRequestError', { code: 'resource_missing', param: 'payment_method' }),
        );
      });

      it('reports the payment method as unusable', async () => {
        await expect(adapter.chargeSavedCard(input)).resolves.toEqual({
          outcome: 'payment_method_unusable',
          reason: 'resource_missing',
        });
      });
    });

    describe('when the idempotency key was reused with different parameters', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockRejectedValue(stripeFailure('StripeIdempotencyError'));
      });

      it('throws stripe_idempotency_conflict', async () => {
        await expect(adapter.chargeSavedCard(input)).rejects.toBeInstanceOf(StripeIdempotencyConflictError);
      });
    });

    describe('when the customer is missing', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockRejectedValue(
          stripeFailureWith('StripeInvalidRequestError', { code: 'resource_missing', param: 'customer' }),
        );
      });

      it('throws stripe_request_rejected', async () => {
        await expect(adapter.chargeSavedCard(input)).rejects.toBeInstanceOf(StripeRejectedError);
      });
    });

    describe('when stripe is unreachable', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockRejectedValue(stripeFailure('StripeConnectionError'));
      });

      it('throws stripe_unavailable', async () => {
        await expect(adapter.chargeSavedCard(input)).rejects.toBeInstanceOf(StripeUnavailableError);
      });
    });
  });

  describe('when finding the close charges of a bid', () => {
    const customer = stripeCustomerId('cus_1');
    const ofBid = bidId('bid-1');

    describe('when the customer has other intents over two pages', () => {
      beforeEach(() => {
        mocks.paymentIntentsList
          .mockResolvedValueOnce({
            data: [
              rawCharge({ id: 'pi_other_bid', metadata: { bidId: 'bid-2', purpose: 'auction_close_charge' } }),
              rawCharge({ id: 'pi_hold', metadata: { attemptId: 'attempt-1' } }),
            ],
            has_more: true,
          })
          .mockResolvedValueOnce({ data: [rawCharge()], has_more: false });
      });

      it('returns only the close charges of the bid', async () => {
        await expect(adapter.findCloseCharges(customer, ofBid)).resolves.toEqual([
          {
            id: 'pi_close',
            status: 'succeeded',
            amountCents: 5_000,
            refundedCents: 0,
            disputed: false,
            dispute: null,
            createdAt: new Date(1_800_000_000_000),
            origin: { kind: 'close_charge', auctionId: 'auction-1', bidId: 'bid-1', bidderId: 'bidder-1' },
          },
        ]);
      });

      it('lists the customer intents with their latest charge', async () => {
        await adapter.findCloseCharges(customer, ofBid);

        expect(mocks.paymentIntentsList).toHaveBeenNthCalledWith(1, {
          customer: 'cus_1',
          limit: 100,
          expand: ['data.latest_charge'],
        });
      });

      it('pages by the last intent id', async () => {
        await adapter.findCloseCharges(customer, ofBid);

        expect(mocks.paymentIntentsList).toHaveBeenNthCalledWith(2, {
          customer: 'cus_1',
          limit: 100,
          expand: ['data.latest_charge'],
          starting_after: 'pi_hold',
        });
      });
    });

    describe('when a charge was refunded', () => {
      beforeEach(() => {
        mocks.paymentIntentsList.mockResolvedValue({
          data: [rawCharge({ latest_charge: { amount_refunded: 700, disputed: false } })],
          has_more: false,
        });
      });

      it('reports the refunded amount', async () => {
        await expect(adapter.findCloseCharges(customer, ofBid)).resolves.toMatchObject([{ refundedCents: 700 }]);
      });
    });

    describe('when a charge was disputed', () => {
      beforeEach(() => {
        mocks.paymentIntentsList.mockResolvedValue({
          data: [rawCharge({ latest_charge: { amount_refunded: 0, disputed: true } })],
          has_more: false,
        });
      });

      it('reports it as disputed', async () => {
        await expect(adapter.findCloseCharges(customer, ofBid)).resolves.toMatchObject([{ disputed: true }]);
      });
    });

    describe('when the latest charge carries no dispute flag', () => {
      beforeEach(() => {
        mocks.paymentIntentsList.mockResolvedValue({
          data: [rawCharge({ latest_charge: { amount_refunded: 0 } })],
          has_more: false,
        });
      });

      it('reports it as disputed', async () => {
        await expect(adapter.findCloseCharges(customer, ofBid)).resolves.toMatchObject([{ disputed: true }]);
      });
    });

    describe('when the latest charge was not expanded', () => {
      beforeEach(() => {
        mocks.paymentIntentsList.mockResolvedValue({
          data: [rawCharge({ latest_charge: 'ch_1' })],
          has_more: false,
        });
      });

      it('reports it as disputed', async () => {
        await expect(adapter.findCloseCharges(customer, ofBid)).resolves.toMatchObject([{ disputed: true }]);
      });
    });

    describe('when a charge has no latest charge', () => {
      beforeEach(() => {
        mocks.paymentIntentsList.mockResolvedValue({
          data: [rawCharge({ status: 'processing', latest_charge: null })],
          has_more: false,
        });
      });

      it('reports nothing refunded', async () => {
        await expect(adapter.findCloseCharges(customer, ofBid)).resolves.toMatchObject([
          { status: 'processing', refundedCents: 0, disputed: false },
        ]);
      });
    });

    describe('intent origin', () => {
      const cases: [string, Record<string, unknown>, unknown][] = [
        [
          'a hold with all its marks',
          {
            capture_method: 'manual',
            metadata: { auctionId: 'auction-1', bidderId: 'bidder-1', attemptId: 'attempt-1' },
          },
          { kind: 'bid_hold', auctionId: 'auction-1', bidderId: 'bidder-1' },
        ],
        [
          'a manual intent without an attempt id',
          { capture_method: 'manual', metadata: { auctionId: 'auction-1', bidderId: 'bidder-1' } },
          { kind: 'unknown' },
        ],
        [
          'an automatic intent with an attempt id and no purpose',
          {
            capture_method: 'automatic',
            metadata: { auctionId: 'auction-1', bidderId: 'bidder-1', attemptId: 'attempt-1' },
          },
          { kind: 'unknown' },
        ],
        [
          'a close charge with an empty bid id',
          { metadata: { auctionId: 'auction-1', bidId: '', bidderId: 'bidder-1', purpose: 'auction_close_charge' } },
          { kind: 'unknown' },
        ],
        ['an intent without metadata', { metadata: {} }, { kind: 'unknown' }],
      ];

      describe.each(cases)('when it is %s', (_label, overrides, expected) => {
        beforeEach(() => {
          mocks.paymentIntentsList.mockResolvedValue({
            data: [rawCharge({ metadata: {}, ...overrides })],
            has_more: false,
          });
        });

        it('reports the origin', async () => {
          const page = await adapter.listIntents({
            createdAfter: new Date('2026-11-01T00:00:00Z'),
            createdBefore: new Date('2026-11-09T00:00:00Z'),
            after: null,
          });

          expect(page.intents[0].origin).toEqual(expected);
        });
      });
    });

    describe('when a charge has a status settlement does not handle', () => {
      beforeEach(() => {
        mocks.paymentIntentsList.mockResolvedValue({
          data: [rawCharge({ status: 'requires_confirmation' })],
          has_more: false,
        });
      });

      it('reports it as other', async () => {
        await expect(adapter.findCloseCharges(customer, ofBid)).resolves.toMatchObject([{ status: 'other' }]);
      });
    });

    describe('when stripe fails', () => {
      beforeEach(() => {
        mocks.paymentIntentsList.mockRejectedValue(stripeFailure('StripeConnectionError'));
      });

      it('throws stripe_unavailable', async () => {
        await expect(adapter.findCloseCharges(customer, ofBid)).rejects.toBeInstanceOf(StripeUnavailableError);
      });
    });

    describe('when a later page fails', () => {
      beforeEach(() => {
        mocks.paymentIntentsList
          .mockResolvedValueOnce({ data: [rawCharge()], has_more: true })
          .mockRejectedValueOnce(stripeFailure('StripeConnectionError'));
      });

      it('throws instead of returning a partial list', async () => {
        await expect(adapter.findCloseCharges(customer, ofBid)).rejects.toBeInstanceOf(StripeUnavailableError);
      });
    });
  });

  describe('when listing intents', () => {
    const window = {
      createdAfter: new Date('2026-11-01T00:00:00Z'),
      createdBefore: new Date('2026-11-09T00:00:00Z'),
      after: null,
    };
    const raw = rawCharge({
      id: 'pi_1',
      status: 'requires_capture',
      capture_method: 'manual',
      latest_charge: null,
      metadata: { auctionId: 'auction-1', bidderId: 'bidder-1', attemptId: 'attempt-1' },
    });

    describe('when more pages exist', () => {
      beforeEach(() => {
        mocks.paymentIntentsList.mockResolvedValue({ data: [raw], has_more: true });
      });

      it('asks for the created window with the charge expanded', async () => {
        await adapter.listIntents(window);

        expect(mocks.paymentIntentsList).toHaveBeenCalledWith({
          created: { gte: 1_793_491_200, lte: 1_794_182_400 },
          limit: 100,
          expand: ['data.latest_charge'],
        });
      });

      it('returns the hold and the next cursor', async () => {
        await expect(adapter.listIntents(window)).resolves.toEqual({
          intents: [
            {
              id: 'pi_1',
              status: 'requires_capture',
              amountCents: 5_000,
              refundedCents: 0,
              disputed: false,
              dispute: null,
              createdAt: new Date(1_800_000_000_000),
              origin: { kind: 'bid_hold', auctionId: 'auction-1', bidderId: 'bidder-1' },
            },
          ],
          nextCursor: 'pi_1',
        });
      });
    });

    describe('when a cursor is given', () => {
      beforeEach(() => {
        mocks.paymentIntentsList.mockResolvedValue({ data: [raw], has_more: false });
      });

      it('starts after it', async () => {
        await adapter.listIntents({ ...window, after: stripePaymentIntentId('pi_0') });

        expect(mocks.paymentIntentsList).toHaveBeenCalledWith(expect.objectContaining({ starting_after: 'pi_0' }));
      });
    });

    describe('when it is the last page', () => {
      beforeEach(() => {
        mocks.paymentIntentsList.mockResolvedValue({ data: [{ ...raw, metadata: {} }], has_more: false });
      });

      it('has no next cursor and an unknown origin', async () => {
        const page = await adapter.listIntents(window);

        expect(page.nextCursor).toBeNull();
        expect(page.intents[0].origin).toEqual({ kind: 'unknown' });
      });
    });

    describe('when the charge was disputed', () => {
      beforeEach(() => {
        mocks.paymentIntentsList.mockResolvedValue({
          data: [{ ...raw, latest_charge: { amount_refunded: 0, disputed: true } }],
          has_more: false,
        });
      });

      it('reports it as disputed', async () => {
        const page = await adapter.listIntents(window);

        expect(page.intents[0].disputed).toBe(true);
      });
    });

    describe('when stripe fails', () => {
      beforeEach(() => {
        mocks.paymentIntentsList.mockRejectedValue(stripeFailure('StripeConnectionError'));
      });

      it('throws stripe_unavailable', async () => {
        await expect(adapter.listIntents(window)).rejects.toBeInstanceOf(StripeUnavailableError);
      });
    });
  });

  describe('when retrieving an intent', () => {
    beforeEach(() => {
      mocks.paymentIntentsRetrieve.mockResolvedValue(
        rawCharge({ id: 'pi_1', latest_charge: { amount_refunded: 5_000, disputed: false }, metadata: {} }),
      );
    });

    it('expands the charge and reports the refunded amount', async () => {
      const intent = await adapter.retrieveIntent(stripePaymentIntentId('pi_1'));

      expect(mocks.paymentIntentsRetrieve).toHaveBeenCalledWith('pi_1', { expand: ['latest_charge'] });
      expect(intent.refundedCents).toBe(5_000);
    });

    describe('when the charge has no dispute', () => {
      it('reports no dispute status without listing disputes', async () => {
        const intent = await adapter.retrieveIntent(stripePaymentIntentId('pi_1'));

        expect(intent.dispute).toBeNull();
        expect(mocks.disputesList).not.toHaveBeenCalled();
      });
    });

    describe('when the charge was disputed and the dispute is not asked for', () => {
      beforeEach(() => {
        mocks.paymentIntentsRetrieve.mockResolvedValue(
          rawCharge({ id: 'pi_1', latest_charge: { amount_refunded: 0, disputed: true }, metadata: {} }),
        );
      });

      it('reports it disputed without listing disputes', async () => {
        const intent = await adapter.retrieveIntent(stripePaymentIntentId('pi_1'));

        expect(intent.disputed).toBe(true);
        expect(intent.dispute).toBeNull();
        expect(mocks.disputesList).not.toHaveBeenCalled();
      });
    });

    describe('when the charge was disputed and the dispute is asked for', () => {
      beforeEach(() => {
        mocks.paymentIntentsRetrieve.mockResolvedValue(
          rawCharge({ id: 'pi_1', latest_charge: { amount_refunded: 0, disputed: true }, metadata: {} }),
        );
        mocks.disputesList.mockResolvedValue({ data: [{ id: 'dp_1', status: 'needs_response' }] });
      });

      it('lists the disputes of the intent', async () => {
        await adapter.retrieveIntent(stripePaymentIntentId('pi_1'), { withDispute: true });

        expect(mocks.disputesList).toHaveBeenCalledWith({ payment_intent: 'pi_1', limit: 10 });
      });

      describe.each([
        ['needs_response', 'open'],
        ['under_review', 'open'],
        ['won', 'won'],
        ['lost', 'lost'],
        ['warning_closed', 'other'],
      ])('when the dispute is %s', (stripeStatus, expected) => {
        beforeEach(() => {
          mocks.disputesList.mockResolvedValue({ data: [{ id: 'dp_1', status: stripeStatus }] });
        });

        it(`reports ${expected}`, async () => {
          const intent = await adapter.retrieveIntent(stripePaymentIntentId('pi_1'), { withDispute: true });

          expect(intent.dispute).toBe(expected);
          expect(intent.disputed).toBe(true);
        });
      });

      describe('when there are several disputes', () => {
        beforeEach(() => {
          mocks.disputesList.mockResolvedValue({
            data: [
              { id: 'dp_1', status: 'won' },
              { id: 'dp_2', status: 'needs_response' },
              { id: 'dp_3', status: 'lost' },
            ],
          });
        });

        it('reports the most severe one', async () => {
          const intent = await adapter.retrieveIntent(stripePaymentIntentId('pi_1'), { withDispute: true });

          expect(intent.dispute).toBe('open');
        });
      });

      describe('when no dispute is listed', () => {
        beforeEach(() => {
          mocks.disputesList.mockResolvedValue({ data: [] });
        });

        it('reports no dispute status while still disputed', async () => {
          const intent = await adapter.retrieveIntent(stripePaymentIntentId('pi_1'), { withDispute: true });

          expect(intent.dispute).toBeNull();
          expect(intent.disputed).toBe(true);
        });
      });

      describe('when listing the disputes fails', () => {
        beforeEach(() => {
          mocks.disputesList.mockRejectedValue(stripeFailure('StripeConnectionError'));
        });

        it('throws stripe_unavailable', async () => {
          await expect(
            adapter.retrieveIntent(stripePaymentIntentId('pi_1'), { withDispute: true }),
          ).rejects.toBeInstanceOf(StripeUnavailableError);
        });
      });
    });
  });

  describe('when retrieving a dispute', () => {
    function rawDispute(overrides: Record<string, unknown> = {}): Record<string, unknown> {
      return {
        id: 'dp_1',
        payment_intent: 'pi_1',
        amount: 5_000,
        status: 'needs_response',
        reason: 'fraudulent',
        evidence_details: { due_by: 1_800_000_000 },
        ...overrides,
      };
    }

    beforeEach(() => {
      mocks.disputesRetrieve.mockResolvedValue(rawDispute());
    });

    it('reads the dispute by id', async () => {
      await adapter.retrieveDispute(stripeDisputeId('dp_1'));

      expect(mocks.disputesRetrieve).toHaveBeenCalledWith('dp_1');
    });

    it('maps the fields onto the snapshot', async () => {
      await expect(adapter.retrieveDispute(stripeDisputeId('dp_1'))).resolves.toEqual({
        id: 'dp_1',
        paymentIntentId: 'pi_1',
        amountCents: 5_000,
        status: 'open',
        evidenceDueBy: new Date(1_800_000_000_000),
        reason: 'fraudulent',
      });
    });

    describe.each([
      ['needs_response', 'open'],
      ['under_review', 'open'],
      ['warning_needs_response', 'open'],
      ['warning_under_review', 'open'],
      ['won', 'won'],
      ['lost', 'lost'],
      ['warning_closed', 'other'],
      ['charge_refunded', 'other'],
    ])('when the stripe status is %s', (stripeStatus, expected) => {
      it(`reports ${expected}`, async () => {
        mocks.disputesRetrieve.mockResolvedValue(rawDispute({ status: stripeStatus }));

        await expect(adapter.retrieveDispute(stripeDisputeId('dp_1'))).resolves.toMatchObject({ status: expected });
      });
    });

    describe('when the payment intent is expanded', () => {
      it('brands the expanded id', async () => {
        mocks.disputesRetrieve.mockResolvedValue(rawDispute({ payment_intent: { id: 'pi_2' } }));

        await expect(adapter.retrieveDispute(stripeDisputeId('dp_1'))).resolves.toMatchObject({
          paymentIntentId: 'pi_2',
        });
      });
    });

    describe('when the dispute has no payment intent', () => {
      it('reports null', async () => {
        mocks.disputesRetrieve.mockResolvedValue(rawDispute({ payment_intent: null }));

        await expect(adapter.retrieveDispute(stripeDisputeId('dp_1'))).resolves.toMatchObject({
          paymentIntentId: null,
        });
      });
    });

    describe('when the dispute has no evidence due date', () => {
      it('reports null', async () => {
        mocks.disputesRetrieve.mockResolvedValue(rawDispute({ evidence_details: { due_by: null } }));

        await expect(adapter.retrieveDispute(stripeDisputeId('dp_1'))).resolves.toMatchObject({
          evidenceDueBy: null,
        });
      });
    });

    describe('when stripe returns a malformed payment intent id', () => {
      it('throws stripe_unavailable', async () => {
        mocks.disputesRetrieve.mockResolvedValue(rawDispute({ payment_intent: 'bogus' }));

        await expect(adapter.retrieveDispute(stripeDisputeId('dp_1'))).rejects.toBeInstanceOf(StripeUnavailableError);
      });
    });

    describe('when stripe fails', () => {
      it('throws stripe_unavailable', async () => {
        mocks.disputesRetrieve.mockRejectedValue(stripeFailure('StripeConnectionError'));

        await expect(adapter.retrieveDispute(stripeDisputeId('dp_1'))).rejects.toBeInstanceOf(StripeUnavailableError);
      });
    });
  });

  describe('when creating a transfer', () => {
    const input = {
      auctionId: auctionId('auction-1'),
      bidId: 'bid-1' as BidId,
      athleteId: ATHLETE,
      paymentIntentId: stripePaymentIntentId('pi_1'),
      destinationAccountId: stripeConnectAccountId('acct_123'),
      grossAmountCents: cents(10_000),
      commissionCents: cents(1_500),
      payoutCents: cents(8_500),
    };

    describe('when the payment intent succeeded with a charge id', () => {
      beforeEach(() => {
        mocks.paymentIntentsRetrieve.mockResolvedValue({ id: 'pi_1', status: 'succeeded', latest_charge: 'ch_1' });
        mocks.transfersCreate.mockResolvedValue({ id: 'tr_1' });
      });

      it('retrieves the payment intent', async () => {
        await adapter.createTransfer(input);

        expect(mocks.paymentIntentsRetrieve).toHaveBeenCalledWith('pi_1');
      });

      it('creates the transfer with the charge as source transaction and the payout idempotency key', async () => {
        await adapter.createTransfer(input);

        expect(mocks.transfersCreate).toHaveBeenCalledWith(
          {
            amount: 8_500,
            currency: 'usd',
            destination: 'acct_123',
            source_transaction: 'ch_1',
            transfer_group: 'auction:auction-1',
            metadata: {
              auctionId: 'auction-1',
              bidId: 'bid-1',
              athleteId: 'athlete-1',
              grossAmountCents: '10000',
              commissionCents: '1500',
            },
          },
          { idempotencyKey: 'auction-payout:auction-1' },
        );
      });

      it('returns the branded transfer id', async () => {
        await expect(adapter.createTransfer(input)).resolves.toEqual({
          outcome: 'transferred',
          transferId: stripeTransferId('tr_1'),
        });
      });
    });

    describe('when the charge comes back expanded', () => {
      beforeEach(() => {
        mocks.paymentIntentsRetrieve.mockResolvedValue({
          id: 'pi_1',
          status: 'succeeded',
          latest_charge: { id: 'ch_2' },
        });
        mocks.transfersCreate.mockResolvedValue({ id: 'tr_1' });
      });

      it('uses the expanded charge id as the source transaction', async () => {
        await adapter.createTransfer(input);

        expect(mocks.transfersCreate).toHaveBeenCalledWith(
          expect.objectContaining({ source_transaction: 'ch_2' }),
          expect.anything(),
        );
      });
    });

    describe('when stripe returns a malformed transfer id', () => {
      beforeEach(() => {
        mocks.paymentIntentsRetrieve.mockResolvedValue({ id: 'pi_1', status: 'succeeded', latest_charge: 'ch_1' });
        mocks.transfersCreate.mockResolvedValue({ id: 'xyz_1' });
      });

      it('maps to stripe_unavailable', async () => {
        await expect(adapter.createTransfer(input)).rejects.toBeInstanceOf(StripeUnavailableError);
      });
    });

    describe('when the payment intent did not succeed', () => {
      beforeEach(() => {
        mocks.paymentIntentsRetrieve.mockResolvedValue({ id: 'pi_1', status: 'requires_capture', latest_charge: null });
      });

      it('maps to stripe_unavailable', async () => {
        await expect(adapter.createTransfer(input)).rejects.toBeInstanceOf(StripeUnavailableError);
      });

      it('does not create a transfer', async () => {
        await adapter.createTransfer(input).catch(() => undefined);

        expect(mocks.transfersCreate).not.toHaveBeenCalled();
      });

      it('logs the intent id and status', async () => {
        await adapter.createTransfer(input).catch(() => undefined);

        expect(logError).toHaveBeenCalledWith(expect.stringContaining('pi_1'));
        expect(logError).toHaveBeenCalledWith(expect.stringContaining('requires_capture'));
      });
    });

    describe('when the payment intent has no charge', () => {
      beforeEach(() => {
        mocks.paymentIntentsRetrieve.mockResolvedValue({ id: 'pi_1', status: 'succeeded', latest_charge: null });
      });

      it('maps to stripe_unavailable', async () => {
        await expect(adapter.createTransfer(input)).rejects.toBeInstanceOf(StripeUnavailableError);
      });

      it('does not create a transfer', async () => {
        await adapter.createTransfer(input).catch(() => undefined);

        expect(mocks.transfersCreate).not.toHaveBeenCalled();
      });
    });

    describe('when stripe rejects the destination', () => {
      beforeEach(() => {
        mocks.paymentIntentsRetrieve.mockResolvedValue({ id: 'pi_1', status: 'succeeded', latest_charge: 'ch_1' });
        mocks.transfersCreate.mockRejectedValue(
          stripeFailureWith('StripeInvalidRequestError', { code: 'account_invalid', param: 'destination' }),
        );
      });

      it('reports destination_not_ready with the code', async () => {
        await expect(adapter.createTransfer(input)).resolves.toEqual({
          outcome: 'destination_not_ready',
          reason: 'account_invalid',
        });
      });

      it('logs a warning naming the auction', async () => {
        await adapter.createTransfer(input);

        expect(logWarn).toHaveBeenCalledWith(expect.stringContaining('auction-1'));
      });
    });

    describe.each([
      ['insufficient capabilities', 'insufficient_capabilities_for_transfer'],
      ['transfers not allowed', 'transfers_not_allowed'],
    ])('when stripe reports %s', (_label, code) => {
      beforeEach(() => {
        mocks.paymentIntentsRetrieve.mockResolvedValue({ id: 'pi_1', status: 'succeeded', latest_charge: 'ch_1' });
        mocks.transfersCreate.mockRejectedValue(stripeFailureWith('StripeInvalidRequestError', { code }));
      });

      it('reports destination_not_ready', async () => {
        await expect(adapter.createTransfer(input)).resolves.toEqual({
          outcome: 'destination_not_ready',
          reason: code,
        });
      });
    });

    describe('when stripe rejects the destination without a code', () => {
      beforeEach(() => {
        mocks.paymentIntentsRetrieve.mockResolvedValue({ id: 'pi_1', status: 'succeeded', latest_charge: 'ch_1' });
        mocks.transfersCreate.mockRejectedValue(
          stripeFailureWith('StripeInvalidRequestError', { param: 'destination' }),
        );
      });

      it('reports destination_not_ready with a fallback reason', async () => {
        await expect(adapter.createTransfer(input)).resolves.toEqual({
          outcome: 'destination_not_ready',
          reason: 'destination_not_ready',
        });
      });
    });

    describe('when stripe rejects the transfer for another reason', () => {
      beforeEach(() => {
        mocks.paymentIntentsRetrieve.mockResolvedValue({ id: 'pi_1', status: 'succeeded', latest_charge: 'ch_1' });
        mocks.transfersCreate.mockRejectedValue(
          stripeFailureWith('StripeInvalidRequestError', { code: 'resource_missing', param: 'amount' }),
        );
      });

      it('maps to stripe_request_rejected', async () => {
        await expect(adapter.createTransfer(input)).rejects.toBeInstanceOf(StripeRejectedError);
      });
    });

    describe('when stripe is unreachable', () => {
      beforeEach(() => {
        mocks.paymentIntentsRetrieve.mockResolvedValue({ id: 'pi_1', status: 'succeeded', latest_charge: 'ch_1' });
        mocks.transfersCreate.mockRejectedValue(stripeFailure('StripeConnectionError'));
      });

      it('maps to stripe_unavailable', async () => {
        await expect(adapter.createTransfer(input)).rejects.toBeInstanceOf(StripeUnavailableError);
      });
    });

    describe('when the api key is rejected', () => {
      beforeEach(() => {
        mocks.paymentIntentsRetrieve.mockResolvedValue({ id: 'pi_1', status: 'succeeded', latest_charge: 'ch_1' });
        mocks.transfersCreate.mockRejectedValue(stripeFailure('StripeAuthenticationError'));
      });

      it('maps to stripe_misconfigured', async () => {
        await expect(adapter.createTransfer(input)).rejects.toBeInstanceOf(StripeMisconfiguredError);
      });
    });

    describe('when the payment intent lookup fails', () => {
      beforeEach(() => {
        mocks.paymentIntentsRetrieve.mockRejectedValue(stripeFailure('StripeConnectionError'));
      });

      it('maps to stripe_unavailable', async () => {
        await expect(adapter.createTransfer(input)).rejects.toBeInstanceOf(StripeUnavailableError);
      });

      it('does not create a transfer', async () => {
        await adapter.createTransfer(input).catch(() => undefined);

        expect(mocks.transfersCreate).not.toHaveBeenCalled();
      });
    });
  });

  describe('when finding a transfer for an auction', () => {
    const AUCTION = auctionId('auction-1');

    describe('when a transfer exists', () => {
      beforeEach(() => {
        mocks.transfersList.mockResolvedValue({ data: [{ id: 'tr_1' }] });
      });

      it('lists by transfer group', async () => {
        await adapter.findTransferForAuction(AUCTION);

        expect(mocks.transfersList).toHaveBeenCalledWith({ transfer_group: 'auction:auction-1', limit: 1 });
      });

      it('returns the branded transfer id', async () => {
        await expect(adapter.findTransferForAuction(AUCTION)).resolves.toBe(stripeTransferId('tr_1'));
      });
    });

    describe('when no transfer exists', () => {
      beforeEach(() => {
        mocks.transfersList.mockResolvedValue({ data: [] });
      });

      it('returns null', async () => {
        await expect(adapter.findTransferForAuction(AUCTION)).resolves.toBeNull();
      });
    });

    describe('when stripe returns a malformed transfer id', () => {
      beforeEach(() => {
        mocks.transfersList.mockResolvedValue({ data: [{ id: 'xyz_1' }] });
      });

      it('maps to stripe_unavailable', async () => {
        await expect(adapter.findTransferForAuction(AUCTION)).rejects.toBeInstanceOf(StripeUnavailableError);
      });
    });

    describe('when stripe is unreachable', () => {
      beforeEach(() => {
        mocks.transfersList.mockRejectedValue(stripeFailure('StripeConnectionError'));
      });

      it('maps to stripe_unavailable', async () => {
        await expect(adapter.findTransferForAuction(AUCTION)).rejects.toBeInstanceOf(StripeUnavailableError);
      });
    });
  });

  describe('when refunding a payment intent', () => {
    const input = {
      paymentIntentId: stripePaymentIntentId('pi_1'),
      amountCents: cents(941),
      auctionId: auctionId('auction-1'),
      bidId: bidId('bid-1'),
      attempt: 1,
    };

    describe('when stripe succeeds', () => {
      beforeEach(() => {
        mocks.refundsCreate.mockResolvedValue({ id: 're_1', status: 'succeeded' });
      });

      it('creates a partial refund with a per-intent idempotency key', async () => {
        await adapter.refundPaymentIntent(input);

        expect(mocks.refundsCreate).toHaveBeenCalledWith(
          {
            payment_intent: 'pi_1',
            amount: 941,
            metadata: { auctionId: 'auction-1', bidId: 'bid-1', purpose: 'proof_expired_refund' },
          },
          { idempotencyKey: 'trial-refund:pi_1' },
        );
      });

      it('reports refunded', async () => {
        await expect(adapter.refundPaymentIntent(input)).resolves.toEqual({ outcome: 'refunded' });
      });
    });

    describe('when the refund is still pending', () => {
      beforeEach(() => {
        mocks.refundsCreate.mockResolvedValue({ id: 're_1', status: 'pending' });
      });

      it('reports refund_not_ready', async () => {
        await expect(adapter.refundPaymentIntent(input)).resolves.toEqual({
          outcome: 'refund_not_ready',
          reason: 'pending',
        });
      });

      it('warns with the payment intent id and status', async () => {
        await adapter.refundPaymentIntent(input);

        expect(logWarn).toHaveBeenCalledWith(expect.stringContaining('pi_1'));
        expect(logWarn).toHaveBeenCalledWith(expect.stringContaining('pending'));
      });
    });

    describe('when an earlier attempt already refunded', () => {
      beforeEach(() => {
        mocks.refundsList.mockResolvedValue({ data: [{ id: 're_1', status: 'succeeded' }] });
      });

      it('lists refunds for the payment intent', async () => {
        await adapter.refundPaymentIntent({ ...input, attempt: 2 });

        expect(mocks.refundsList).toHaveBeenCalledWith({ payment_intent: 'pi_1', limit: 1 });
      });

      it('reports already_refunded without creating', async () => {
        await expect(adapter.refundPaymentIntent({ ...input, attempt: 2 })).resolves.toEqual({
          outcome: 'already_refunded',
        });

        expect(mocks.refundsCreate).not.toHaveBeenCalled();
      });
    });

    describe('when an earlier attempt left no refund', () => {
      beforeEach(() => {
        mocks.refundsList.mockResolvedValue({ data: [] });
        mocks.refundsCreate.mockResolvedValue({ id: 're_1', status: 'succeeded' });
      });

      it('creates the refund', async () => {
        await expect(adapter.refundPaymentIntent({ ...input, attempt: 2 })).resolves.toEqual({
          outcome: 'refunded',
        });

        expect(mocks.refundsCreate).toHaveBeenCalled();
      });
    });

    describe('when stripe is unreachable', () => {
      beforeEach(() => {
        mocks.refundsCreate.mockRejectedValue(stripeFailure('StripeConnectionError'));
      });

      it('throws stripe_unavailable', async () => {
        await expect(adapter.refundPaymentIntent(input)).rejects.toBeInstanceOf(StripeUnavailableError);
      });
    });
  });

  describe('when stripe fails', () => {
    beforeEach(() => {
      mocks.accountLinksCreate.mockRejectedValue(stripeFailure('StripeInvalidRequestError', 'secret detail acct_999'));
    });

    it('keeps the raw message out of the error', async () => {
      const failure = await adapter.createOnboardingLink(stripeConnectAccountId('acct_123')).catch((error) => error);

      expect(failure.message).toBe('stripe_request_rejected');
    });

    it('logs the raw message and request id', async () => {
      await adapter.createOnboardingLink(stripeConnectAccountId('acct_123')).catch(() => undefined);

      expect(logError).toHaveBeenCalledWith(expect.stringContaining('secret detail acct_999'));
      expect(logError).toHaveBeenCalledWith(expect.stringContaining('req_1'));
    });
  });

  describe('when creating a refund', () => {
    const PI = stripePaymentIntentId('pi_1');

    describe('when stripe succeeds', () => {
      beforeEach(() => {
        mocks.refundsCreate.mockResolvedValue({ id: 're_1', payment_intent: 'pi_1', amount: 1500 });
      });

      it('sends the payment intent, amount and idempotency key through verbatim', async () => {
        await adapter.createRefund({
          paymentIntentId: PI,
          amountCents: cents(1500),
          idempotencyKey: 'dispute-refund:d-1',
        });

        expect(mocks.refundsCreate).toHaveBeenCalledWith(
          { payment_intent: 'pi_1', amount: 1500 },
          { idempotencyKey: 'dispute-refund:d-1' },
        );
      });

      it('logs the refund id', async () => {
        await adapter.createRefund({
          paymentIntentId: PI,
          amountCents: cents(1500),
          idempotencyKey: 'dispute-refund:d-1',
        });

        expect(logLog).toHaveBeenCalledWith(expect.stringContaining('re_1'));
      });
    });

    describe('when stripe rejects with a card error', () => {
      beforeEach(() => {
        mocks.refundsCreate.mockRejectedValue(stripeFailure('StripeCardError'));
      });

      it('maps to stripe_request_rejected', async () => {
        await expect(
          adapter.createRefund({ paymentIntentId: PI, amountCents: cents(1500), idempotencyKey: 'dispute-refund:d-1' }),
        ).rejects.toBeInstanceOf(StripeRejectedError);
      });
    });

    describe('when stripe fails with a network error', () => {
      beforeEach(() => {
        mocks.refundsCreate.mockRejectedValue(stripeFailure('StripeAPIError'));
      });

      it('maps to stripe_unavailable', async () => {
        await expect(
          adapter.createRefund({ paymentIntentId: PI, amountCents: cents(1500), idempotencyKey: 'dispute-refund:d-1' }),
        ).rejects.toBeInstanceOf(StripeUnavailableError);
      });
    });
  });

  describe('when listing refunds for a payment intent', () => {
    const PI = stripePaymentIntentId('pi_1');

    describe('when a refund exists', () => {
      beforeEach(() => {
        mocks.refundsList.mockResolvedValue({ data: [{ id: 're_1' }] });
      });

      it('returns true and queries by payment intent', async () => {
        await expect(adapter.hasRefund(PI)).resolves.toBe(true);

        expect(mocks.refundsList).toHaveBeenCalledWith({ payment_intent: 'pi_1', limit: 1 });
      });
    });

    describe('when no refund exists', () => {
      beforeEach(() => {
        mocks.refundsList.mockResolvedValue({ data: [] });
      });

      it('returns false', async () => {
        await expect(adapter.hasRefund(PI)).resolves.toBe(false);
      });
    });

    describe('when stripe fails with a network error', () => {
      beforeEach(() => {
        mocks.refundsList.mockRejectedValue(stripeFailure('StripeAPIError'));
      });

      it('maps to stripe_unavailable', async () => {
        await expect(adapter.hasRefund(PI)).rejects.toBeInstanceOf(StripeUnavailableError);
      });
    });
  });
});

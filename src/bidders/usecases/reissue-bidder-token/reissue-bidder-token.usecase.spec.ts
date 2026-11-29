import { ConflictException, Logger, UnauthorizedException } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { BidderToken } from '../../../common/bidder-token';
import { InvalidValueError } from '../../../common/domain-error';
import type { BidderId } from '../../../common/ids';
import { StripeRejectedError, StripeUnavailableError } from '../../../common/stripe-errors';
import type { StripeCustomerId, StripePaymentMethodId, StripeSetupIntentId } from '../../../common/stripe-ids';
import type { SetupIntentSnapshot, StripeGateway } from '../../../stripe/stripe-gateway';
import type { BidderTokenService } from '../../bidder-token.service';
import type { SyncPaymentMethodUsecase } from '../sync-payment-method/sync-payment-method.usecase';
import { ReissueBidderTokenUsecase } from './reissue-bidder-token.usecase';
import type { ReissueBidderTokenUsecaseDb } from './reissue-bidder-token.usecase.db';

describe('ReissueBidderTokenUsecase', () => {
  const id = 'bidder-1' as BidderId;
  const customerId = 'cus_1' as StripeCustomerId;
  const setupIntentId = 'seti_1' as StripeSetupIntentId;
  const paymentMethodId = 'pm_1' as StripePaymentMethodId;
  const secret = 'seti_1_secret_abc';
  const issuedToken = 'new.signed.token' as BidderToken;
  const expiresAt = new Date('2026-11-29T12:00:00Z');
  const input = { bidderToken: 'old.signed.token', setupIntentClientSecret: secret };
  let db: DeepMockProxy<ReissueBidderTokenUsecaseDb>;
  let gateway: DeepMockProxy<StripeGateway>;
  let tokens: DeepMockProxy<BidderTokenService>;
  let sync: DeepMockProxy<SyncPaymentMethodUsecase>;
  let logSpies: MockInstance[];
  let usecase: ReissueBidderTokenUsecase;

  function row(overrides: Record<string, unknown> = {}): never {
    return {
      id,
      stripeCustomerId: customerId,
      defaultPaymentMethodId: null,
      tokenVersion: 0,
      ...overrides,
    } as never;
  }

  function intent(overrides: Partial<SetupIntentSnapshot> = {}): SetupIntentSnapshot {
    return {
      id: setupIntentId,
      clientSecret: secret,
      status: 'succeeded',
      customerId,
      paymentMethodId,
      paymentMethodTypes: ['card'],
      ...overrides,
    };
  }

  function loggedText(): string {
    return JSON.stringify(logSpies.map((spy) => spy.mock.calls));
  }

  beforeEach(() => {
    logSpies = (['warn', 'error', 'log', 'debug'] as const).map((level) =>
      vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined),
    );
    db = mockDeep<ReissueBidderTokenUsecaseDb>();
    gateway = mockDeep<StripeGateway>();
    tokens = mockDeep<BidderTokenService>();
    sync = mockDeep<SyncPaymentMethodUsecase>();
    tokens.verify.mockResolvedValue({ bidderId: id, tokenVersion: 0 });
    tokens.issue.mockResolvedValue({ token: issuedToken, expiresAt });
    gateway.retrieveSetupIntent.mockResolvedValue(intent());
    db.findById
      .mockResolvedValueOnce(row())
      .mockResolvedValueOnce(row({ defaultPaymentMethodId: paymentMethodId, tokenVersion: 1 }));
    sync.execute.mockResolvedValue('saved');
    usecase = new ReissueBidderTokenUsecase(db, gateway, tokens, sync);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when the webhook has not saved the card yet', () => {
    it('retrieves the setup intent named by the client secret', async () => {
      await usecase.execute(input);

      expect(gateway.retrieveSetupIntent).toHaveBeenCalledWith(setupIntentId);
    });

    it('syncs the card from the setup intent', async () => {
      await usecase.execute(input);

      expect(sync.execute).toHaveBeenCalledWith({ setupIntentId, customerId, paymentMethodId });
    });

    it('issues a token with the re-read version', async () => {
      const result = await usecase.execute(input);

      expect(result).toEqual({ bidderToken: issuedToken, bidderTokenExpiresAt: expiresAt });
      expect(tokens.issue).toHaveBeenCalledWith(id, 1);
    });

    it('never logs the client secret', async () => {
      await usecase.execute(input);

      expect(loggedText()).not.toContain('secret_');
    });
  });

  describe('when the card from this setup intent is already saved', () => {
    beforeEach(() => {
      db.findById.mockReset();
      db.findById.mockResolvedValue(row({ defaultPaymentMethodId: paymentMethodId, tokenVersion: 1 }));
    });

    it('does not sync', async () => {
      await usecase.execute(input);

      expect(sync.execute).not.toHaveBeenCalled();
    });

    it('issues a token with the current version', async () => {
      await usecase.execute(input);

      expect(tokens.issue).toHaveBeenCalledWith(id, 1);
    });
  });

  describe('when the presented token is already current', () => {
    beforeEach(() => {
      tokens.verify.mockResolvedValue({ bidderId: id, tokenVersion: 1 });
      db.findById.mockReset();
      db.findById.mockResolvedValue(row({ defaultPaymentMethodId: paymentMethodId, tokenVersion: 1 }));
    });

    it('rejects with bidder_token_required', async () => {
      await expect(usecase.execute(input)).rejects.toEqual(new UnauthorizedException('bidder_token_required'));
    });

    it('issues nothing', async () => {
      await usecase.execute(input).catch(() => undefined);

      expect(tokens.issue).not.toHaveBeenCalled();
    });

    it('logs the bidder and both versions', async () => {
      await usecase.execute(input).catch(() => undefined);

      expect(loggedText()).toMatch(/bidder-1.*version 1.*version 1/);
    });
  });

  describe('when the presented token is newer than the stored version', () => {
    beforeEach(() => {
      tokens.verify.mockResolvedValue({ bidderId: id, tokenVersion: 2 });
      db.findById.mockReset();
      db.findById.mockResolvedValue(row({ defaultPaymentMethodId: paymentMethodId, tokenVersion: 1 }));
    });

    it('rejects with bidder_token_required', async () => {
      await expect(usecase.execute(input)).rejects.toEqual(new UnauthorizedException('bidder_token_required'));
    });
  });

  describe('when the inline sync does not bump the version past the presented token', () => {
    beforeEach(() => {
      db.findById.mockReset();
      db.findById
        .mockResolvedValueOnce(row())
        .mockResolvedValueOnce(row({ defaultPaymentMethodId: paymentMethodId, tokenVersion: 0 }));
    });

    it('rejects with bidder_token_required', async () => {
      await expect(usecase.execute(input)).rejects.toEqual(new UnauthorizedException('bidder_token_required'));
    });
  });

  describe('when the token is rejected', () => {
    beforeEach(() => {
      tokens.verify.mockRejectedValue(new UnauthorizedException('bidder_token_required'));
    });

    it('rejects with bidder_token_required', async () => {
      await expect(usecase.execute(input)).rejects.toThrow('bidder_token_required');
    });

    it('never reads the bidder or calls stripe', async () => {
      await usecase.execute(input).catch(() => undefined);

      expect(db.findById).not.toHaveBeenCalled();
      expect(gateway.retrieveSetupIntent).not.toHaveBeenCalled();
    });
  });

  describe('when the client secret is malformed', () => {
    it('throws stripe_setup_intent_client_secret_invalid', async () => {
      await expect(usecase.execute({ ...input, setupIntentClientSecret: 'nope' })).rejects.toEqual(
        new InvalidValueError('stripe_setup_intent_client_secret_invalid'),
      );
    });
  });

  describe('when the token bidder no longer exists', () => {
    beforeEach(() => {
      db.findById.mockReset();
      db.findById.mockResolvedValue(null);
    });

    it('rejects with bidder_token_required', async () => {
      await expect(usecase.execute(input)).rejects.toEqual(new UnauthorizedException('bidder_token_required'));
    });

    it('never calls stripe', async () => {
      await usecase.execute(input).catch(() => undefined);

      expect(gateway.retrieveSetupIntent).not.toHaveBeenCalled();
    });
  });

  describe('when the bidder has no stripe customer', () => {
    beforeEach(() => {
      db.findById.mockReset();
      db.findById.mockResolvedValue(row({ stripeCustomerId: null }));
    });

    it('rejects with bidder_token_required', async () => {
      await expect(usecase.execute(input)).rejects.toEqual(new UnauthorizedException('bidder_token_required'));
    });

    it('never calls stripe', async () => {
      await usecase.execute(input).catch(() => undefined);

      expect(gateway.retrieveSetupIntent).not.toHaveBeenCalled();
    });
  });

  describe('when stripe does not know the setup intent', () => {
    beforeEach(() => {
      gateway.retrieveSetupIntent.mockRejectedValue(new StripeRejectedError());
    });

    it('rejects with bidder_token_required', async () => {
      await expect(usecase.execute(input)).rejects.toEqual(new UnauthorizedException('bidder_token_required'));
    });
  });

  describe('when stripe is unavailable', () => {
    beforeEach(() => {
      gateway.retrieveSetupIntent.mockRejectedValue(new StripeUnavailableError());
    });

    it('propagates the error', async () => {
      await expect(usecase.execute(input)).rejects.toBeInstanceOf(StripeUnavailableError);
    });

    it('issues nothing', async () => {
      await usecase.execute(input).catch(() => undefined);

      expect(tokens.issue).not.toHaveBeenCalled();
    });
  });

  describe('when the client secret does not match', () => {
    const forged = { ...input, setupIntentClientSecret: 'seti_1_secret_forged' };

    it('rejects with bidder_token_required', async () => {
      await expect(usecase.execute(forged)).rejects.toEqual(new UnauthorizedException('bidder_token_required'));
    });

    it('never logs either secret', async () => {
      await usecase.execute(forged).catch(() => undefined);

      expect(loggedText()).not.toContain('secret_');
    });

    it('does not sync', async () => {
      await usecase.execute(forged).catch(() => undefined);

      expect(sync.execute).not.toHaveBeenCalled();
    });
  });

  describe('when the client secret differs only in length', () => {
    it('rejects with bidder_token_required', async () => {
      await expect(usecase.execute({ ...input, setupIntentClientSecret: `${secret}x` })).rejects.toEqual(
        new UnauthorizedException('bidder_token_required'),
      );
    });
  });

  describe('when the setup intent belongs to another customer', () => {
    beforeEach(() => {
      gateway.retrieveSetupIntent.mockResolvedValue(intent({ customerId: 'cus_other' as StripeCustomerId }));
    });

    it('rejects with bidder_token_required', async () => {
      await expect(usecase.execute(input)).rejects.toEqual(new UnauthorizedException('bidder_token_required'));
    });

    it('does not sync', async () => {
      await usecase.execute(input).catch(() => undefined);

      expect(sync.execute).not.toHaveBeenCalled();
    });
  });

  describe('when the setup intent has no customer', () => {
    beforeEach(() => {
      gateway.retrieveSetupIntent.mockResolvedValue(intent({ customerId: null }));
    });

    it('rejects with bidder_token_required', async () => {
      await expect(usecase.execute(input)).rejects.toEqual(new UnauthorizedException('bidder_token_required'));
    });
  });

  describe('when the setup intent is not card-only', () => {
    beforeEach(() => {
      gateway.retrieveSetupIntent.mockResolvedValue(intent({ paymentMethodTypes: ['card', 'link'] }));
    });

    it('rejects with bidder_token_required', async () => {
      await expect(usecase.execute(input)).rejects.toEqual(new UnauthorizedException('bidder_token_required'));
    });
  });

  describe('when the setup intent has not succeeded', () => {
    beforeEach(() => {
      gateway.retrieveSetupIntent.mockResolvedValue(intent({ status: 'requires_action' }));
    });

    it('rejects with setup_intent_not_succeeded', async () => {
      await expect(usecase.execute(input)).rejects.toEqual(new ConflictException('setup_intent_not_succeeded'));
    });

    it('does not sync', async () => {
      await usecase.execute(input).catch(() => undefined);

      expect(sync.execute).not.toHaveBeenCalled();
    });
  });

  describe('when the setup intent has no payment method', () => {
    beforeEach(() => {
      gateway.retrieveSetupIntent.mockResolvedValue(intent({ paymentMethodId: null }));
    });

    it('rejects with setup_intent_not_succeeded', async () => {
      await expect(usecase.execute(input)).rejects.toEqual(new ConflictException('setup_intent_not_succeeded'));
    });
  });

  describe('when another card was saved first', () => {
    beforeEach(() => {
      db.findById.mockReset();
      db.findById.mockResolvedValue(row({ defaultPaymentMethodId: 'pm_squatter', tokenVersion: 1 }));
    });

    it('rejects with bidder_token_required', async () => {
      await expect(usecase.execute(input)).rejects.toEqual(new UnauthorizedException('bidder_token_required'));
    });

    it('issues nothing', async () => {
      await usecase.execute(input).catch(() => undefined);

      expect(tokens.issue).not.toHaveBeenCalled();
    });
  });

  describe('when the inline sync loses to another card', () => {
    beforeEach(() => {
      db.findById.mockReset();
      db.findById
        .mockResolvedValueOnce(row())
        .mockResolvedValueOnce(row({ defaultPaymentMethodId: 'pm_squatter', tokenVersion: 1 }));
      sync.execute.mockResolvedValue('ignored_existing_card');
    });

    it('rejects with bidder_token_required', async () => {
      await expect(usecase.execute(input)).rejects.toEqual(new UnauthorizedException('bidder_token_required'));
    });
  });

  describe('when the sync could not save any card', () => {
    beforeEach(() => {
      db.findById.mockReset();
      db.findById.mockResolvedValue(row());
      sync.execute.mockResolvedValue('invalid_card_data');
    });

    it('rejects with card_not_saved', async () => {
      await expect(usecase.execute(input)).rejects.toEqual(new ConflictException('card_not_saved'));
    });

    it('issues nothing', async () => {
      await usecase.execute(input).catch(() => undefined);

      expect(tokens.issue).not.toHaveBeenCalled();
    });
  });

  describe('when the bidder disappears during the sync', () => {
    beforeEach(() => {
      db.findById.mockReset();
      db.findById.mockResolvedValueOnce(row()).mockResolvedValueOnce(null);
    });

    it('rejects with bidder_token_required', async () => {
      await expect(usecase.execute(input)).rejects.toEqual(new UnauthorizedException('bidder_token_required'));
    });
  });
});

import { timingSafeEqual } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConflictError, UnauthorizedError } from '../../../common/domain-error';
import type { BidderToken } from '../../../common/bidder-token';
import type { BidderId } from '../../../common/ids';
import { StripeRejectedError } from '../../../common/stripe-errors';
import {
  setupIntentIdFromClientSecret,
  type StripeCustomerId,
  type StripePaymentMethodId,
  type StripeSetupIntentId,
} from '../../../common/stripe-ids';
import { StripeGateway, type SetupIntentSnapshot } from '../../../stripe/stripe-gateway';
import { BidderTokenService } from '../../bidder-token.service';
import {
  SyncPaymentMethodUsecase,
  type SyncPaymentMethodCommand,
} from '../sync-payment-method/sync-payment-method.usecase';
import { ReissueBidderTokenUsecaseDb, type ReissueBidderRecord } from './reissue-bidder-token.usecase.db';

export type ReissueBidderTokenInput = { bidderToken: string | undefined; setupIntentClientSecret: string };

export type ReissueBidderTokenResult = { bidderToken: BidderToken; bidderTokenExpiresAt: Date };

@Injectable()
export class ReissueBidderTokenUsecase {
  private readonly logger = new Logger(ReissueBidderTokenUsecase.name);

  constructor(
    private readonly db: ReissueBidderTokenUsecaseDb,
    private readonly gateway: StripeGateway,
    private readonly tokens: BidderTokenService,
    private readonly syncPaymentMethod: SyncPaymentMethodUsecase,
  ) {}

  async execute(input: ReissueBidderTokenInput): Promise<ReissueBidderTokenResult> {
    const verified = await this.tokens.verify(input.bidderToken);
    const id = verified.bidderId;
    const setupIntentId = setupIntentIdFromClientSecret(input.setupIntentClientSecret);
    const bidder = await this.db.findById(id);

    if (bidder === null) {
      throw this.reject(`token bidder ${id} not found`);
    }

    if (bidder.stripeCustomerId == null) {
      throw this.reject(`bidder ${id} has no Stripe customer`);
    }

    const customerId = bidder.stripeCustomerId;
    const intent = await this.retrieveIntent(setupIntentId);
    const paymentMethodId = this.provenPaymentMethod(intent, input.setupIntentClientSecret, customerId, id);
    const current = await this.ensureCardSaved(id, bidder, { setupIntentId, customerId, paymentMethodId });

    this.assertSavedCard(current, paymentMethodId, setupIntentId);

    if (verified.tokenVersion >= current.tokenVersion) {
      throw this.reject(
        `bidder ${id} presented token version ${verified.tokenVersion}, stored version ${current.tokenVersion} is not newer`,
      );
    }

    const issued = await this.tokens.issue(id, current.tokenVersion);

    this.logger.log(`Reissued bidder token for ${id} at version ${current.tokenVersion}`);

    return { bidderToken: issued.token, bidderTokenExpiresAt: issued.expiresAt };
  }

  private async retrieveIntent(setupIntentId: StripeSetupIntentId): Promise<SetupIntentSnapshot> {
    try {
      return await this.gateway.retrieveSetupIntent(setupIntentId);
    } catch (error) {
      if (error instanceof StripeRejectedError) {
        throw this.reject(`setup intent ${setupIntentId} rejected by Stripe`);
      }

      throw error;
    }
  }

  private provenPaymentMethod(
    intent: SetupIntentSnapshot,
    clientSecret: string,
    customerId: StripeCustomerId,
    id: BidderId,
  ): StripePaymentMethodId {
    if (!this.secretsMatch(intent.clientSecret, clientSecret)) {
      throw this.reject(`client secret mismatch for setup intent ${intent.id}`);
    }

    if (intent.customerId !== customerId) {
      throw this.reject(`setup intent ${intent.id} belongs to ${intent.customerId ?? 'no customer'}, not bidder ${id}`);
    }

    if (intent.paymentMethodTypes.length !== 1 || intent.paymentMethodTypes[0] !== 'card') {
      this.logger.error(`Setup intent ${intent.id} for bidder ${id} is not card-only`);

      throw new UnauthorizedError('bidder_token_required');
    }

    if (intent.status !== 'succeeded' || intent.paymentMethodId == null) {
      this.logger.warn(`Setup intent ${intent.id} for bidder ${id} is ${intent.status}, token not reissued`);

      throw new ConflictError('setup_intent_not_succeeded');
    }

    return intent.paymentMethodId;
  }

  private async ensureCardSaved(
    id: BidderId,
    bidder: ReissueBidderRecord,
    command: SyncPaymentMethodCommand,
  ): Promise<ReissueBidderRecord> {
    if (bidder.defaultPaymentMethodId != null) {
      return bidder;
    }

    const outcome = await this.syncPaymentMethod.execute(command);

    this.logger.debug(`Inline sync of setup intent ${command.setupIntentId} for bidder ${id}: ${outcome}`);

    const current = await this.db.findById(id);

    if (current === null) {
      throw this.reject(`bidder ${id} disappeared during card sync`);
    }

    return current;
  }

  private assertSavedCard(
    current: ReissueBidderRecord,
    paymentMethodId: StripePaymentMethodId,
    setupIntentId: StripeSetupIntentId,
  ): void {
    if (current.defaultPaymentMethodId == null) {
      this.logger.error(`Bidder ${current.id} still has no card after syncing setup intent ${setupIntentId}`);

      throw new ConflictError('card_not_saved');
    }

    if (current.defaultPaymentMethodId !== paymentMethodId) {
      throw this.reject(`bidder ${current.id} saved card is not the card from setup intent ${setupIntentId}`);
    }
  }

  private secretsMatch(expected: string, received: string): boolean {
    const expectedBytes = Buffer.from(expected, 'utf8');
    const receivedBytes = Buffer.from(received, 'utf8');

    return expectedBytes.length === receivedBytes.length && timingSafeEqual(expectedBytes, receivedBytes);
  }

  private reject(reason: string): UnauthorizedError {
    this.logger.warn(`Bidder token reissue rejected: ${reason}`);

    return new UnauthorizedError('bidder_token_required');
  }
}

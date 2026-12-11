import { Injectable } from '@nestjs/common';
import { StripeGateway } from '../stripe/stripe-gateway';
import { EscrowTransactionDb, type HoldRelease } from './escrow-transaction.db';

@Injectable()
export class EscrowTransactionService {
  constructor(
    private readonly db: EscrowTransactionDb,
    private readonly stripe: StripeGateway,
  ) {}

  async releaseHold(release: HoldRelease): Promise<void> {
    await this.stripe.cancelHold(release.paymentIntentId);
    await this.db.recordVoided(release);
  }

  async recordLapsedHold(release: HoldRelease): Promise<void> {
    await this.db.recordVoided(release);
  }
}

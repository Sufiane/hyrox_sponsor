import { Injectable, Logger } from '@nestjs/common';
import { normalizeEmail } from '../../../common/email';
import { bidderId, type BidderId } from '../../../common/ids';
import { Notifier, type OutboundMessage } from '../../../notifications/notifier';
import { BidderRecoveryConfig } from '../../bidder-recovery.config';
import { bidderRecoveryMessage } from '../../bidder-recovery-messages';
import { BidderRecoveryTokenService } from '../../bidder-recovery-token.service';
import { RequestBidderRecoveryUsecaseDb } from './request-bidder-recovery.usecase.db';

const COOLDOWN_MILLISECONDS = 60_000;
const HOUR_MILLISECONDS = 3_600_000;
const HOURLY_TOKEN_CAP = 5;

export type RequestBidderRecoveryInput = { email: string };

@Injectable()
export class RequestBidderRecoveryUsecase {
  private readonly logger = new Logger(RequestBidderRecoveryUsecase.name);

  constructor(
    private readonly db: RequestBidderRecoveryUsecaseDb,
    private readonly tokens: BidderRecoveryTokenService,
    private readonly config: BidderRecoveryConfig,
    private readonly notifier: Notifier,
  ) {}

  async execute(input: RequestBidderRecoveryInput): Promise<void> {
    const email = normalizeEmail(input.email);
    const bidder = await this.db.findByEmail(email);

    if (bidder === null || bidder.defaultPaymentMethodId == null) {
      return;
    }

    const id = bidderId(bidder.id);
    const now = new Date();

    if (await this.isRateLimited(id, now)) {
      this.logger.debug(`Recovery request for bidder ${id} skipped by rate limit`);

      return;
    }

    const created = this.tokens.create();
    const issued = await this.db.issueToken({
      bidderId: id,
      tokenHash: created.hash,
      expiresAt: new Date(now.getTime() + this.config.ttlSeconds * 1000),
      now,
    });

    this.deliver(
      issued.id,
      bidderRecoveryMessage({
        to: email,
        recoveryUrl: `${this.config.webBaseUrl}/bidder/recover?token=${created.token}`,
        tokenId: issued.id,
        ttlMinutes: Math.round(this.config.ttlSeconds / 60),
      }),
    );
  }

  private async isRateLimited(id: BidderId, now: Date): Promise<boolean> {
    const latest = await this.db.findLatestCreatedAt(id);

    if (latest !== null && now.getTime() - latest.getTime() < COOLDOWN_MILLISECONDS) {
      return true;
    }

    const recent = await this.db.countCreatedSince(id, new Date(now.getTime() - HOUR_MILLISECONDS));

    return recent >= HOURLY_TOKEN_CAP;
  }

  private deliver(tokenId: string, message: OutboundMessage): void {
    this.notifier.send(message).catch((error: unknown) => {
      const errorClass = error instanceof Error ? error.name : typeof error;

      this.logger.warn(`Recovery link delivery failed for token ${tokenId}: ${errorClass}`);
    });
  }
}

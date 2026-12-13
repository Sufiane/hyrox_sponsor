import { Injectable, Logger } from '@nestjs/common';
import type { BidderToken } from '../../../common/bidder-token';
import { UnauthorizedError } from '../../../common/domain-error';
import { BidderRecoveryTokenService } from '../../bidder-recovery-token.service';
import { BidderTokenService } from '../../bidder-token.service';
import { RedeemBidderRecoveryUsecaseDb } from './redeem-bidder-recovery.usecase.db';

export type RedeemBidderRecoveryInput = { token: string };

export type RedeemBidderRecoveryResult = { bidderToken: BidderToken; bidderTokenExpiresAt: Date };

@Injectable()
export class RedeemBidderRecoveryUsecase {
  private readonly logger = new Logger(RedeemBidderRecoveryUsecase.name);

  constructor(
    private readonly db: RedeemBidderRecoveryUsecaseDb,
    private readonly recoveryTokens: BidderRecoveryTokenService,
    private readonly bidderTokens: BidderTokenService,
  ) {}

  async execute(input: RedeemBidderRecoveryInput): Promise<RedeemBidderRecoveryResult> {
    const consumed = await this.db.consumeAndBumpVersion(this.recoveryTokens.hash(input.token));

    if (consumed === null) {
      this.logger.warn('Bidder recovery link rejected: unknown, used or expired');

      throw new UnauthorizedError('bidder_recovery_link_invalid');
    }

    const issued = await this.bidderTokens.issue(consumed.bidderId, consumed.tokenVersion);

    this.logger.log(`Redeemed bidder recovery for ${consumed.bidderId} at version ${consumed.tokenVersion}`);

    return { bidderToken: issued.token, bidderTokenExpiresAt: issued.expiresAt };
  }
}

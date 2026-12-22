import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuctionId, BidId } from '../../../common/ids';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { Notifier, type OutboundMessage } from '../../../notifications/notifier';
import { PaymentRecoveryTokenService } from '../../payment-recovery-token.service';
import type { NotificationContext } from './notification-context';
import { SettleAuctionsUsecaseDb } from './settle-auctions.usecase.db';
import { settlementMessages, type SettlementOutcome } from './settlement-messages';

function errorClass(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error;
}

@Injectable()
export class SettlementNotifier {
  private readonly logger = new Logger(SettlementNotifier.name);

  constructor(
    private readonly db: SettleAuctionsUsecaseDb,
    private readonly notifier: Notifier,
    private readonly tokens: PaymentRecoveryTokenService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async notify(auctionId: AuctionId, bidId: BidId, outcome: SettlementOutcome): Promise<void> {
    try {
      const context = await this.db.loadNotificationContext(auctionId, bidId);

      if (context === null) {
        this.logger.warn(`Auction ${auctionId} has no bid ${bidId} to notify about`);

        return;
      }

      const ready = outcome === 'action_required' ? await this.withRecoveryLink(context) : context;

      if (ready === null) {
        return;
      }

      this.logBlockedPayout(outcome, ready);

      const webBaseUrl = this.config.get('WEB_BASE_URL', { infer: true });

      for (const message of settlementMessages(outcome, ready, webBaseUrl)) {
        await this.deliver(auctionId, message);
      }
    } catch (error) {
      this.logger.warn(`Auction ${auctionId} ${outcome} notifications skipped: ${errorClass(error)}`);
    }
  }

  private logBlockedPayout(outcome: SettlementOutcome, context: NotificationContext): void {
    if (outcome !== 'paid' || context.payoutStatus === 'READY') {
      return;
    }

    this.logger.warn(
      `settlement_payout_blocked auction=${context.auctionId} athlete=${context.athleteId} status=${context.payoutStatus}`,
    );
  }

  private async withRecoveryLink(context: NotificationContext): Promise<NotificationContext | null> {
    const baseUrl = this.config.get('PAYMENT_RECOVERY_BASE_URL', { infer: true });

    if (baseUrl === undefined) {
      this.logger.error(`Auction ${context.auctionId} action required notification skipped: recovery base url unset`);

      return null;
    }

    if (context.actionDeadlineAt === null) {
      this.logger.error(`Auction ${context.auctionId} action required notification skipped: no action deadline`);

      return null;
    }

    const token = await this.tokens.issue(
      { auctionId: context.auctionId, bidId: context.bidId },
      context.actionDeadlineAt,
    );

    return { ...context, recoveryLink: `${baseUrl}/pay/${token}` };
  }

  private async deliver(auctionId: AuctionId, message: OutboundMessage): Promise<void> {
    try {
      await this.notifier.send(message);
    } catch (error) {
      this.logger.warn(`Auction ${auctionId} notification ${message.kind} failed: ${errorClass(error)}`);
    }
  }
}

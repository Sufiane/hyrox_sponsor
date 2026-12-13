import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Cents } from '../../../common/money';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { Notifier } from '../../../notifications/notifier';
import { athleteBanMessage } from '../../../trust/athlete-ban-message';
import type { NewBan } from '../../../trust/new-ban';
import type { ExpireTarget, RemindTarget } from './expire-proofs.usecase.db';
import {
  proofDeadlineReminderMessage,
  proofExpiredRefundAthleteMessage,
  proofExpiredRefundBidderMessage,
} from './expire-messages';

function errorClass(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error;
}

@Injectable()
export class ExpireNotifier {
  private readonly logger = new Logger(ExpireNotifier.name);

  constructor(
    private readonly notifier: Notifier,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async notifyReminder(target: RemindTarget): Promise<void> {
    try {
      const webBaseUrl = this.config.get('WEB_BASE_URL', { infer: true });

      await this.notifier.send(
        proofDeadlineReminderMessage({
          auctionId: target.auctionId,
          zone: target.zone,
          raceName: target.raceName,
          athleteName: target.athlete.name,
          athleteEmail: target.athlete.email,
          proofDeadlineAt: target.proofDeadlineAt,
          webBaseUrl,
        }),
      );
    } catch (error) {
      this.logger.warn(`Auction ${target.auctionId} reminder notification skipped: ${errorClass(error)}`);
    }
  }

  async notifyBan(target: ExpireTarget, ban: NewBan): Promise<void> {
    try {
      await this.notifier.send(
        athleteBanMessage({
          athleteId: target.athlete.athleteId,
          athleteName: target.athlete.name,
          athleteEmail: target.athlete.email,
          activeCount: ban.activeCount,
          bannedAt: ban.bannedAt,
        }),
      );
    } catch (error) {
      this.logger.warn(`Athlete ${target.athlete.athleteId} ban notification skipped: ${errorClass(error)}`);
    }
  }

  async notifyRefund(target: ExpireTarget, feeCents: Cents, refundCents: Cents): Promise<void> {
    try {
      if (target.bidder === null) {
        this.logger.warn(`Auction ${target.auctionId} bidder refund notification skipped: no bidder`);
      } else {
        await this.notifier.send(
          proofExpiredRefundBidderMessage({
            auctionId: target.auctionId,
            zone: target.zone,
            raceName: target.raceName,
            bidderEmail: target.bidder.email,
            refundCents,
            feeCents,
          }),
        );
      }

      await this.notifier.send(
        proofExpiredRefundAthleteMessage({
          auctionId: target.auctionId,
          zone: target.zone,
          raceName: target.raceName,
          athleteEmail: target.athlete.email,
          refundCents,
          feeCents,
          proofDeadlineAt: target.proofDeadlineAt,
        }),
      );
    } catch (error) {
      this.logger.warn(`Auction ${target.auctionId} refund notification skipped: ${errorClass(error)}`);
    }
  }
}

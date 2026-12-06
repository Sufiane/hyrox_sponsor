import { Injectable, Logger } from '@nestjs/common';
import type { Cents } from '../../../common/money';
import { Notifier } from '../../../notifications/notifier';
import type { PayoutTarget } from './payout-auctions.usecase.db';
import { payoutSentMessage } from './payout-messages';

function errorClass(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error;
}

@Injectable()
export class PayoutNotifier {
  private readonly logger = new Logger(PayoutNotifier.name);

  constructor(private readonly notifier: Notifier) {}

  async notify(target: PayoutTarget, commissionCents: Cents, payoutCents: Cents): Promise<void> {
    try {
      const wonBid = target.wonBid;

      if (wonBid === null) {
        this.logger.warn(`Auction ${target.auctionId} payout notification skipped: no winning bid`);

        return;
      }

      await this.notifier.send(
        payoutSentMessage({
          auctionId: target.auctionId,
          zone: target.zone,
          raceName: target.raceName,
          athleteName: target.athlete.name,
          athleteEmail: target.athlete.email,
          grossAmountCents: wonBid.amountCents,
          commissionCents,
          payoutCents,
        }),
      );
    } catch (error) {
      this.logger.warn(`Auction ${target.auctionId} payout notification skipped: ${errorClass(error)}`);
    }
  }
}

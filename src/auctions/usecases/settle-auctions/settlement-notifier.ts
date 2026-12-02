import { Injectable, Logger } from '@nestjs/common';
import type { AuctionId } from '../../../common/ids';
import { Notifier, type OutboundMessage } from '../../../notifications/notifier';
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
  ) {}

  async notify(auctionId: AuctionId, outcome: SettlementOutcome): Promise<void> {
    try {
      const context = await this.db.loadNotificationContext(auctionId);

      if (context === null) {
        this.logger.warn(`Auction ${auctionId} has no winning bid to notify about`);

        return;
      }

      for (const message of settlementMessages(outcome, context)) {
        await this.deliver(auctionId, message);
      }
    } catch (error) {
      this.logger.warn(`Auction ${auctionId} ${outcome} notifications skipped: ${errorClass(error)}`);
    }
  }

  private async deliver(auctionId: AuctionId, message: OutboundMessage): Promise<void> {
    try {
      await this.notifier.send(message);
    } catch (error) {
      this.logger.warn(`Auction ${auctionId} notification ${message.kind} failed: ${errorClass(error)}`);
    }
  }
}

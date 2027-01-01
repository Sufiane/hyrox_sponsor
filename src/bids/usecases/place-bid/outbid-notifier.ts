import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { normalizeEmail } from '../../../common/email';
import type { AuctionId, BidId } from '../../../common/ids';
import type { Cents } from '../../../common/money';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { Notifier } from '../../../notifications/notifier';
import { outbidMessage } from './outbid-messages';
import type { OutbidContact } from './place-bid.usecase.db';

function errorClass(error: unknown): string {
  return error instanceof Error ? error.constructor.name : typeof error;
}

@Injectable()
export class OutbidNotifier {
  private readonly logger = new Logger(OutbidNotifier.name);

  constructor(
    private readonly notifier: Notifier,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async notify(input: {
    auctionId: AuctionId;
    outbidBidId: BidId;
    contact: OutbidContact;
    newLeadingCents: Cents;
  }): Promise<void> {
    try {
      await this.notifier.send(
        outbidMessage({
          auctionId: input.auctionId,
          outbidBidId: input.outbidBidId,
          zone: input.contact.zone,
          raceName: input.contact.raceName,
          bidderEmail: normalizeEmail(input.contact.email),
          newLeadingCents: input.newLeadingCents,
          webBaseUrl: this.config.get('WEB_BASE_URL', { infer: true }),
        }),
      );
    } catch (error) {
      this.logger.warn(`Bid ${input.outbidBidId} outbid notification skipped: ${errorClass(error)}`);
    }
  }
}

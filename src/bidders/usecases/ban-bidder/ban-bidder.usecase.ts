import { Injectable, Logger } from '@nestjs/common';
import { NotFoundError } from '../../../common/domain-error';
import { BAN_REASON_MANUAL, DAY_MS } from '../../bidder-strike.policy';
import type { BanBidderInput } from './ban-bidder-input';
import { BanBidderUsecaseDb } from './ban-bidder.usecase.db';

@Injectable()
export class BanBidderUsecase {
  private readonly logger = new Logger(BanBidderUsecase.name);

  constructor(private readonly db: BanBidderUsecaseDb) {}

  async execute(input: BanBidderInput): Promise<void> {
    const now = new Date();
    const banExpiresAt =
      input.durationDays === undefined ? null : new Date(now.getTime() + input.durationDays * DAY_MS);
    const banned = await this.db.ban({
      bidderId: input.bidderId,
      bannedAt: now,
      banExpiresAt,
      banReason: BAN_REASON_MANUAL,
    });

    if (!banned) {
      this.logger.warn(`Bidder ${input.bidderId} not found when banning`);

      throw new NotFoundError('bidder_not_found');
    }

    const length = input.durationDays === undefined ? 'permanent' : `${input.durationDays} days`;

    this.logger.log(`Bidder ${input.bidderId} banned by ${input.staffId} (${length})`);
  }
}

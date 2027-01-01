import { Injectable, Logger } from '@nestjs/common';
import { NotFoundError } from '../common/domain-error';
import type { BidderId, BidderStrikeId, StaffId } from '../common/ids';
import { BidderStrikeDb, type BidderStrikeListItem } from './bidder-strike.db';
import { BidderStrikeConfig } from './bidder-strike.config';
import { isBidderBanned } from './bidder-strike.policy';
import { BanBidderUsecase } from './usecases/ban-bidder/ban-bidder.usecase';
import { ReverseBidderStrikeUsecase } from './usecases/reverse-bidder-strike/reverse-bidder-strike.usecase';
import { UnbanBidderUsecase } from './usecases/unban-bidder/unban-bidder.usecase';

export type BidderStrikeList = {
  strikes: BidderStrikeListItem[];
  activeCount: number;
  ban: { isBanned: boolean; bannedAt: Date | null; banExpiresAt: Date | null; banReason: string | null };
  thresholds: { tempBanThreshold: number; permanentBanThreshold: number; tempBanDays: number; expiryDays: number };
};

@Injectable()
export class BidderStrikeService {
  private readonly logger = new Logger(BidderStrikeService.name);

  constructor(
    private readonly db: BidderStrikeDb,
    private readonly config: BidderStrikeConfig,
    private readonly reverseBidderStrikeUsecase: ReverseBidderStrikeUsecase,
    private readonly banBidderUsecase: BanBidderUsecase,
    private readonly unbanBidderUsecase: UnbanBidderUsecase,
  ) {}

  async listStrikes(bidderId: BidderId): Promise<BidderStrikeList> {
    const summary = await this.db.findSummary(bidderId);

    if (summary === null) {
      this.logger.warn(`Bidder ${bidderId} not found when listing strikes`);

      throw new NotFoundError('bidder_not_found');
    }

    const now = new Date();
    const [strikes, activeCount] = await Promise.all([
      this.db.findByBidder(bidderId),
      this.db.countActive(bidderId, now, this.config),
    ]);

    return {
      strikes,
      activeCount,
      ban: {
        isBanned: isBidderBanned(summary, now),
        bannedAt: summary.bannedAt,
        banExpiresAt: summary.banExpiresAt,
        banReason: summary.banReason,
      },
      thresholds: {
        tempBanThreshold: this.config.tempBanThreshold,
        permanentBanThreshold: this.config.permanentBanThreshold,
        tempBanDays: this.config.tempBanDays,
        expiryDays: this.config.expiryDays,
      },
    };
  }

  reverseStrike(strikeId: BidderStrikeId, staffId: StaffId): Promise<void> {
    return this.reverseBidderStrikeUsecase.execute({ strikeId, staffId });
  }

  ban(bidderId: BidderId, staffId: StaffId, input: { durationDays?: number }): Promise<void> {
    return this.banBidderUsecase.execute({ bidderId, staffId, durationDays: input.durationDays });
  }

  unban(bidderId: BidderId, staffId: StaffId): Promise<void> {
    return this.unbanBidderUsecase.execute({ bidderId, staffId });
  }
}

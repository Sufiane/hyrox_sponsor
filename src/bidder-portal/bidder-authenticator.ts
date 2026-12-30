import { Injectable, Logger } from '@nestjs/common';
import { BidderTokenService } from '../bidders/bidder-token.service';
import { UnauthorizedError } from '../common/domain-error';
import type { BidderId } from '../common/ids';
import { BidderPortalDb } from './bidder-portal.db';

@Injectable()
export class BidderAuthenticator {
  private readonly logger = new Logger(BidderAuthenticator.name);

  constructor(
    private readonly db: BidderPortalDb,
    private readonly tokens: BidderTokenService,
  ) {}

  async authenticate(rawToken: string | undefined): Promise<BidderId> {
    const verified = await this.tokens.verify(rawToken);
    const bidder = await this.db.findBidderAuth(verified.bidderId);

    if (bidder === null) {
      this.logger.warn(`Bidder token presented for unknown bidder ${verified.bidderId}`);

      throw new UnauthorizedError('bidder_token_required');
    }

    this.tokens.assertCurrent(verified, bidder);

    return bidder.id;
  }
}

import { Injectable } from '@nestjs/common';
import type { BidderRecoveryTokenHash } from '../../../common/bidder-recovery-token-hash';
import { bidderId, type BidderId } from '../../../common/ids';
import { PrismaService } from '../../../prisma/prisma.service';

export type ConsumedRecovery = { bidderId: BidderId; tokenVersion: number };

@Injectable()
export class RedeemBidderRecoveryUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  consumeAndBumpVersion(tokenHash: BidderRecoveryTokenHash): Promise<ConsumedRecovery | null> {
    return this.prisma.$transaction(async (tx): Promise<ConsumedRecovery | null> => {
      const consumed = await tx.$queryRaw<Array<{ bidder_id: string }>>`
        UPDATE "bidder_recovery_tokens"
        SET "used_at" = now()
        WHERE "token_hash" = ${tokenHash}
          AND "used_at" IS NULL
          AND "expires_at" > now()
        RETURNING "bidder_id"`;

      if (consumed.length !== 1) {
        return null;
      }

      const bidder = await tx.bidder.update({
        where: { id: consumed[0].bidder_id },
        data: { tokenVersion: { increment: 1 } },
        select: { id: true, tokenVersion: true },
      });

      return { bidderId: bidderId(bidder.id), tokenVersion: bidder.tokenVersion };
    });
  }
}

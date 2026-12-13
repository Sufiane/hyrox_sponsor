import { Injectable } from '@nestjs/common';
import type { BidderRecoveryTokenHash } from '../../../common/bidder-recovery-token-hash';
import type { NormalizedEmail } from '../../../common/email';
import type { BidderId } from '../../../common/ids';
import { PrismaService } from '../../../prisma/prisma.service';

@Injectable()
export class RequestBidderRecoveryUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  findByEmail(email: NormalizedEmail): Promise<{ id: string; defaultPaymentMethodId: string | null } | null> {
    return this.prisma.bidder.findUnique({
      where: { email },
      select: { id: true, defaultPaymentMethodId: true },
    });
  }

  async findLatestCreatedAt(id: BidderId): Promise<Date | null> {
    const token = await this.prisma.bidderRecoveryToken.findFirst({
      where: { bidderId: id },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });

    if (token == null) {
      return null;
    }

    return token.createdAt;
  }

  countCreatedSince(id: BidderId, since: Date): Promise<number> {
    return this.prisma.bidderRecoveryToken.count({
      where: { bidderId: id, createdAt: { gte: since } },
    });
  }

  issueToken(input: {
    bidderId: BidderId;
    tokenHash: BidderRecoveryTokenHash;
    expiresAt: Date;
    now: Date;
  }): Promise<{ id: string }> {
    return this.prisma.$transaction(async (tx): Promise<{ id: string }> => {
      await tx.bidderRecoveryToken.updateMany({
        where: { bidderId: input.bidderId, usedAt: null },
        data: { usedAt: input.now },
      });

      return tx.bidderRecoveryToken.create({
        data: { bidderId: input.bidderId, tokenHash: input.tokenHash, expiresAt: input.expiresAt },
        select: { id: true },
      });
    });
  }
}

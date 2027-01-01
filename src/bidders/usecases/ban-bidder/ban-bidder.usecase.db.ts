import { Injectable } from '@nestjs/common';
import type { BidderId } from '../../../common/ids';
import { PrismaService } from '../../../prisma/prisma.service';

export type BanBidderDbInput = {
  bidderId: BidderId;
  bannedAt: Date;
  banExpiresAt: Date | null;
  banReason: string;
};

@Injectable()
export class BanBidderUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  async ban(input: BanBidderDbInput): Promise<boolean> {
    const result = await this.prisma.bidder.updateMany({
      where: { id: input.bidderId },
      data: { bannedAt: input.bannedAt, banExpiresAt: input.banExpiresAt, banReason: input.banReason },
    });

    return result.count === 1;
  }
}

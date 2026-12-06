import { Injectable } from '@nestjs/common';
import type { AthleteId } from '../common/ids';
import type { EmailVerificationTokenHash } from '../common/email-verification-token-hash';
import { PrismaService } from '../prisma/prisma.service';

export type ConsumeVerificationResult = 'verified' | 'invalid' | 'athlete_banned';

@Injectable()
export class EmailVerificationTokenDb {
  constructor(private readonly prisma: PrismaService) {}

  async issueToken(input: {
    athleteId: AthleteId;
    tokenHash: EmailVerificationTokenHash;
    expiresAt: Date;
    now: Date;
  }): Promise<{ id: string }> {
    return this.prisma.$transaction(async (tx): Promise<{ id: string }> => {
      await tx.emailVerificationToken.updateMany({
        where: { athleteId: input.athleteId, usedAt: null },
        data: { usedAt: input.now },
      });

      const token = await tx.emailVerificationToken.create({
        data: {
          athleteId: input.athleteId,
          tokenHash: input.tokenHash,
          expiresAt: input.expiresAt,
        },
        select: { id: true },
      });

      return token;
    });
  }

  async findLatestCreatedAt(athleteId: AthleteId): Promise<Date | null> {
    const token = await this.prisma.emailVerificationToken.findFirst({
      where: { athleteId },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });

    if (token == null) {
      return null;
    }

    return token.createdAt;
  }

  async consumeAndVerifyAthlete(tokenHash: EmailVerificationTokenHash, now: Date): Promise<ConsumeVerificationResult> {
    return this.prisma.$transaction(async (tx): Promise<ConsumeVerificationResult> => {
      const token = await tx.emailVerificationToken.findUnique({
        where: { tokenHash },
        select: { id: true, athleteId: true, usedAt: true, expiresAt: true, athlete: { select: { isBanned: true } } },
      });

      if (token == null) {
        return 'invalid';
      }

      if (token.usedAt != null) {
        return 'invalid';
      }

      if (token.expiresAt <= now) {
        return 'invalid';
      }

      if (token.athlete.isBanned) {
        return 'athlete_banned';
      }

      const consumed = await tx.emailVerificationToken.updateMany({
        where: { id: token.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });

      if (consumed.count !== 1) {
        return 'invalid';
      }

      await tx.athlete.updateMany({
        where: { id: token.athleteId as AthleteId, emailVerifiedAt: null },
        data: { emailVerifiedAt: now },
      });

      return 'verified';
    });
  }
}

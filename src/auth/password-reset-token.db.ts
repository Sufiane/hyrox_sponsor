import { Injectable } from '@nestjs/common';
import type { AthleteId } from '../common/ids';
import type { PasswordHash } from '../common/password-hash';
import type { PasswordResetTokenHash } from '../common/password-reset-token-hash';
import { PrismaService } from '../prisma/prisma.service';

export type ConsumePasswordResetResult =
  | { outcome: 'reset'; athleteId: AthleteId }
  | { outcome: 'invalid' }
  | { outcome: 'athlete_banned'; athleteId: AthleteId };

@Injectable()
export class PasswordResetTokenDb {
  constructor(private readonly prisma: PrismaService) {}

  issueToken(input: {
    athleteId: AthleteId;
    tokenHash: PasswordResetTokenHash;
    expiresAt: Date;
  }): Promise<{ id: string }> {
    return this.prisma.passwordResetToken.create({
      data: { athleteId: input.athleteId, tokenHash: input.tokenHash, expiresAt: input.expiresAt },
      select: { id: true },
    });
  }

  async findLatestCreatedAt(athleteId: AthleteId): Promise<Date | null> {
    const token = await this.prisma.passwordResetToken.findFirst({
      where: { athleteId },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });

    return token?.createdAt ?? null;
  }

  consumeAndResetPassword(input: {
    tokenHash: PasswordResetTokenHash;
    passwordHash: PasswordHash;
    now: Date;
  }): Promise<ConsumePasswordResetResult> {
    return this.prisma.$transaction(async (tx): Promise<ConsumePasswordResetResult> => {
      const token = await tx.passwordResetToken.findUnique({
        where: { tokenHash: input.tokenHash },
        select: { id: true, athleteId: true, usedAt: true, expiresAt: true, athlete: { select: { isBanned: true } } },
      });

      if (token == null || token.usedAt != null || token.expiresAt <= input.now) {
        return { outcome: 'invalid' };
      }

      const athleteId = token.athleteId as AthleteId;

      if (token.athlete.isBanned) {
        return { outcome: 'athlete_banned', athleteId };
      }

      const consumed = await tx.passwordResetToken.updateMany({
        where: { id: token.id, usedAt: null, expiresAt: { gt: input.now } },
        data: { usedAt: input.now },
      });

      if (consumed.count !== 1) {
        return { outcome: 'invalid' };
      }

      await tx.athlete.update({ where: { id: athleteId }, data: { passwordHash: input.passwordHash } });
      await tx.passwordResetToken.updateMany({ where: { athleteId, usedAt: null }, data: { usedAt: input.now } });
      await tx.refreshToken.updateMany({ where: { athleteId, revokedAt: null }, data: { revokedAt: input.now } });

      return { outcome: 'reset', athleteId };
    });
  }
}

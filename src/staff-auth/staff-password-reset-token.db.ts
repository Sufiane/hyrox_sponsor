import { Injectable } from '@nestjs/common';
import type { StaffId } from '../common/ids';
import type { PasswordHash } from '../common/password-hash';
import type { PasswordResetTokenHash } from '../common/password-reset-token-hash';
import { PrismaService } from '../prisma/prisma.service';

export type ConsumeStaffPasswordResetResult =
  { outcome: 'reset'; staffId: StaffId } | { outcome: 'invalid' } | { outcome: 'staff_inactive'; staffId: StaffId };

@Injectable()
export class StaffPasswordResetTokenDb {
  constructor(private readonly prisma: PrismaService) {}

  issueToken(input: { staffId: StaffId; tokenHash: PasswordResetTokenHash; expiresAt: Date }): Promise<{ id: string }> {
    return this.prisma.staffPasswordResetToken.create({
      data: { staffId: input.staffId, tokenHash: input.tokenHash, expiresAt: input.expiresAt },
      select: { id: true },
    });
  }

  async findLatestCreatedAt(staffId: StaffId): Promise<Date | null> {
    const token = await this.prisma.staffPasswordResetToken.findFirst({
      where: { staffId },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });

    return token?.createdAt ?? null;
  }

  consumeAndResetPassword(input: {
    tokenHash: PasswordResetTokenHash;
    passwordHash: PasswordHash;
    now: Date;
  }): Promise<ConsumeStaffPasswordResetResult> {
    return this.prisma.$transaction(async (tx): Promise<ConsumeStaffPasswordResetResult> => {
      const token = await tx.staffPasswordResetToken.findUnique({
        where: { tokenHash: input.tokenHash },
        select: { id: true, staffId: true, usedAt: true, expiresAt: true, staff: { select: { isActive: true } } },
      });

      if (token == null || token.usedAt != null || token.expiresAt <= input.now) {
        return { outcome: 'invalid' };
      }

      const staffId = token.staffId as StaffId;

      if (!token.staff.isActive) {
        return { outcome: 'staff_inactive', staffId };
      }

      const consumed = await tx.staffPasswordResetToken.updateMany({
        where: { id: token.id, usedAt: null, expiresAt: { gt: input.now } },
        data: { usedAt: input.now },
      });

      if (consumed.count !== 1) {
        return { outcome: 'invalid' };
      }

      await tx.staffMember.update({
        where: { id: staffId },
        data: { passwordHash: input.passwordHash, tokensValidAfter: input.now },
      });
      await tx.staffPasswordResetToken.updateMany({ where: { staffId, usedAt: null }, data: { usedAt: input.now } });
      await tx.staffRefreshToken.updateMany({ where: { staffId, revokedAt: null }, data: { revokedAt: input.now } });

      return { outcome: 'reset', staffId };
    });
  }
}

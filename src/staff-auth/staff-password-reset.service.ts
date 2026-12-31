import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import {
  PASSWORD_RESET_REQUESTED_STATUS,
  PASSWORD_RESET_TOKEN_INVALID,
  type PasswordResetRequestedResult,
} from '@hyrox-sponsor/shared/password-reset';
import { normalizeEmail, type NormalizedEmail } from '../common/email';
import { withMinimumDuration } from '../common/minimum-duration';
import { createPasswordResetToken, hashPasswordResetToken } from '../common/password-reset-token';
import { Notifier, type OutboundMessage } from '../notifications/notifier';
import { PasswordHasher } from '../auth/password-hasher';
import { StaffAuthConfig } from './staff-auth.config';
import { staffPasswordResetMessage } from './staff-password-reset-messages';
import { StaffPasswordResetTokenDb } from './staff-password-reset-token.db';
import { StaffService } from './staff.service';

const RESET_COOLDOWN_MILLISECONDS = 60_000;
const REQUEST_MINIMUM_MILLISECONDS = 400;
const SECONDS_PER_MINUTE = 60;
const MILLISECONDS_PER_SECOND = 1000;

@Injectable()
export class StaffPasswordResetService {
  private readonly logger = new Logger(StaffPasswordResetService.name);

  constructor(
    private readonly staffService: StaffService,
    private readonly tokenDb: StaffPasswordResetTokenDb,
    private readonly hasher: PasswordHasher,
    private readonly notifier: Notifier,
    private readonly config: StaffAuthConfig,
  ) {}

  requestReset(rawEmail: string): Promise<PasswordResetRequestedResult> {
    return withMinimumDuration(REQUEST_MINIMUM_MILLISECONDS, () => this.issueIfEligible(normalizeEmail(rawEmail)));
  }

  async confirmReset(rawToken: string, newPassword: string): Promise<void> {
    const tokenHash = hashPasswordResetToken(rawToken);
    const passwordHash = await this.hasher.hash(newPassword);
    const result = await this.tokenDb.consumeAndResetPassword({ tokenHash, passwordHash, now: new Date() });

    if (result.outcome === 'reset') {
      return;
    }

    if (result.outcome === 'staff_inactive') {
      this.logger.warn(`Password reset refused: staff ${result.staffId} is inactive`);
    } else {
      this.logger.warn('Password reset rejected: token invalid, used or expired');
    }

    throw new BadRequestException(PASSWORD_RESET_TOKEN_INVALID);
  }

  private async issueIfEligible(email: NormalizedEmail): Promise<PasswordResetRequestedResult> {
    const staff = await this.staffService.findByEmail(email);

    if (staff == null || !staff.isActive) {
      this.logger.warn('Password reset skipped: no eligible staff member for the email');

      return { status: PASSWORD_RESET_REQUESTED_STATUS };
    }

    const latest = await this.tokenDb.findLatestCreatedAt(staff.id);

    if (latest != null && Date.now() - latest.getTime() < RESET_COOLDOWN_MILLISECONDS) {
      this.logger.warn(`Password reset skipped: cooldown active for staff ${staff.id}`);

      return { status: PASSWORD_RESET_REQUESTED_STATUS };
    }

    const now = new Date();
    const created = createPasswordResetToken();
    const issued = await this.tokenDb.issueToken({
      staffId: staff.id,
      tokenHash: created.hash,
      expiresAt: new Date(now.getTime() + this.config.passwordResetTtlSeconds * MILLISECONDS_PER_SECOND),
    });

    this.sendInBackground(
      staffPasswordResetMessage({
        to: email,
        staffName: staff.name,
        resetUrl: `${this.config.webBaseUrl}/staff/reset-password?token=${created.token}`,
        tokenId: issued.id,
        expiresInMinutes: Math.round(this.config.passwordResetTtlSeconds / SECONDS_PER_MINUTE),
      }),
      issued.id,
    );

    return { status: PASSWORD_RESET_REQUESTED_STATUS };
  }

  // Awaiting the mailer would leak (via latency or a 500) whether the email exists.
  private sendInBackground(message: OutboundMessage, tokenId: string): void {
    this.notifier.send(message).catch((error: unknown) => {
      this.logger.error(`Password reset mail failed for token ${tokenId}: ${String(error)}`);
    });
  }
}

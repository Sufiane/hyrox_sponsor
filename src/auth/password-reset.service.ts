import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import {
  PASSWORD_RESET_REQUESTED_STATUS,
  PASSWORD_RESET_TOKEN_INVALID,
  type PasswordResetRequestedResult,
} from '@hyrox-sponsor/shared/password-reset';
import { AthleteService } from '../athletes/athlete.service';
import { normalizeEmail, type NormalizedEmail } from '../common/email';
import { withMinimumDuration } from '../common/minimum-duration';
import { createPasswordResetToken, hashPasswordResetToken } from '../common/password-reset-token';
import { Notifier, type OutboundMessage } from '../notifications/notifier';
import { AuthConfig } from './auth.config';
import { passwordResetMessage } from './auth-password-reset-messages';
import { PasswordHasher } from './password-hasher';
import { PasswordResetTokenDb } from './password-reset-token.db';

const RESET_COOLDOWN_MILLISECONDS = 60_000;
const REQUEST_MINIMUM_MILLISECONDS = 400;
const SECONDS_PER_MINUTE = 60;
const MILLISECONDS_PER_SECOND = 1000;

@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);

  constructor(
    private readonly athleteService: AthleteService,
    private readonly tokenDb: PasswordResetTokenDb,
    private readonly hasher: PasswordHasher,
    private readonly notifier: Notifier,
    private readonly config: AuthConfig,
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

    if (result.outcome === 'athlete_banned') {
      this.logger.warn(`Password reset refused: athlete ${result.athleteId} is banned`);
    } else {
      this.logger.warn('Password reset rejected: token invalid, used or expired');
    }

    throw new BadRequestException(PASSWORD_RESET_TOKEN_INVALID);
  }

  private async issueIfEligible(email: NormalizedEmail): Promise<PasswordResetRequestedResult> {
    const athlete = await this.athleteService.findByEmail(email);

    if (athlete == null || athlete.emailVerifiedAt == null || athlete.isBanned) {
      this.logger.warn('Password reset skipped: no eligible athlete for the email');

      return { status: PASSWORD_RESET_REQUESTED_STATUS };
    }

    const latest = await this.tokenDb.findLatestCreatedAt(athlete.id);

    if (latest != null && Date.now() - latest.getTime() < RESET_COOLDOWN_MILLISECONDS) {
      this.logger.warn(`Password reset skipped: cooldown active for athlete ${athlete.id}`);

      return { status: PASSWORD_RESET_REQUESTED_STATUS };
    }

    const now = new Date();
    const created = createPasswordResetToken();
    const issued = await this.tokenDb.issueToken({
      athleteId: athlete.id,
      tokenHash: created.hash,
      expiresAt: new Date(now.getTime() + this.config.passwordResetTtlSeconds * MILLISECONDS_PER_SECOND),
    });

    this.sendInBackground(
      passwordResetMessage({
        to: email,
        athleteName: athlete.name,
        resetUrl: `${this.config.webBaseUrl}/reset-password?token=${created.token}`,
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

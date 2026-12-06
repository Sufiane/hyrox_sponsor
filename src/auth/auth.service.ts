import { BadRequestException, ForbiddenException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { AthleteService } from '../athletes/athlete.service';
import { toPublicAthlete, type PublicAthlete } from '../athletes/public-athlete';
import { normalizeEmail } from '../common/email';
import type { AthleteId } from '../common/ids';
import { Notifier } from '../notifications/notifier';
import { AuthConfig } from './auth.config';
import { duplicateSignupNoticeMessage, emailVerificationMessage } from './auth-verification-messages';
import { EmailVerificationTokenDb } from './email-verification-token.db';
import { PasswordHasher } from './password-hasher';
import { RefreshTokenDb } from './refresh-token.db';
import { TokenService } from './token.service';

const RESEND_COOLDOWN_MILLISECONDS = 60_000;

export type AuthTokens = { accessToken: string; refreshToken: string; expiresIn: number };
export type AuthResult = AuthTokens & { athlete: PublicAthlete };
export type VerificationPendingResult = { status: 'verification_pending' };

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly athleteService: AthleteService,
    private readonly refreshTokenDb: RefreshTokenDb,
    private readonly tokenService: TokenService,
    private readonly hasher: PasswordHasher,
    private readonly config: AuthConfig,
    private readonly tokenDb: EmailVerificationTokenDb,
    private readonly notifier: Notifier,
  ) {}

  async signup(input: {
    name: string;
    email: string;
    password: string;
    adultAttested?: boolean;
    tosVersion?: string;
  }): Promise<VerificationPendingResult> {
    this.athleteService.assertAdultAttested(input.adultAttested);
    const tosVersion = this.athleteService.assertTosAccepted(input.tosVersion);
    const email = normalizeEmail(input.email);

    const passwordHash = await this.hasher.hash(input.password);
    const result = await this.athleteService.registerPending({
      name: input.name,
      email,
      passwordHash,
      adultAttested: input.adultAttested,
      tosVersion,
    });

    if (result.outcome === 'created' || result.outcome === 'pending_updated') {
      await this.issueVerificationEmail(result.athlete.id, email, result.athlete.name);

      return { status: 'verification_pending' };
    }

    const minuteBucket = Math.floor(Date.now() / 60_000);

    await this.notifier.send(
      duplicateSignupNoticeMessage({
        to: email,
        loginUrl: `${this.config.webBaseUrl}/login`,
        keySuffix: `${result.athlete.id}:${minuteBucket}`,
      }),
    );

    return { status: 'verification_pending' };
  }

  async verifyEmail(rawToken: string): Promise<void> {
    const tokenHash = this.tokenService.hashEmailVerificationToken(rawToken);
    const outcome = await this.tokenDb.consumeAndVerifyAthlete(tokenHash, new Date());

    if (outcome === 'invalid') {
      this.logger.warn('Verify email rejected: verification token invalid');

      throw new BadRequestException('verification_token_invalid');
    }

    if (outcome === 'athlete_banned') {
      this.logger.warn('Verify email refused: athlete is banned');

      throw new ForbiddenException('athlete_banned');
    }
  }

  async resendVerificationEmail(rawEmail: string): Promise<VerificationPendingResult> {
    const email = normalizeEmail(rawEmail);
    const athlete = await this.athleteService.findByEmail(email);

    if (athlete != null && athlete.emailVerifiedAt == null && !athlete.isBanned) {
      const latest = await this.tokenDb.findLatestCreatedAt(athlete.id);

      if (latest == null || Date.now() - latest.getTime() >= RESEND_COOLDOWN_MILLISECONDS) {
        await this.issueVerificationEmail(athlete.id, email, athlete.name);
      }
    }

    return { status: 'verification_pending' };
  }

  async login(input: { email: string; password: string }): Promise<AuthResult> {
    const email = normalizeEmail(input.email);
    const athlete = await this.athleteService.findByEmail(email);

    if (!athlete) {
      await this.hasher.verifyDummy(input.password);
      this.logger.warn('Login failed: unknown email');

      throw new UnauthorizedException('invalid_credentials');
    }

    const isPasswordVerified = await this.hasher.verify(athlete.passwordHash, input.password);

    if (!isPasswordVerified) {
      this.logger.warn(`Login failed: wrong password for athlete ${athlete.id}`);

      throw new UnauthorizedException('invalid_credentials');
    }

    if (athlete.isBanned) {
      this.logger.warn(`Login refused: athlete ${athlete.id} is banned`);

      throw new ForbiddenException('athlete_banned');
    }

    if (athlete.emailVerifiedAt == null) {
      this.logger.warn(`Login refused: athlete ${athlete.id} email not verified`);

      throw new ForbiddenException('email_not_verified');
    }

    const tokens = await this.issueTokens(athlete.id);

    return { ...tokens, athlete: toPublicAthlete(athlete) };
  }

  async refresh(refreshToken: string): Promise<AuthTokens> {
    const row = await this.refreshTokenDb.findByHash(this.tokenService.hashRefreshToken(refreshToken));

    if (!row) {
      this.logger.warn('Refresh rejected: unknown token');

      throw new UnauthorizedException('invalid_refresh_token');
    }

    if (row.revokedAt != null) {
      return this.rejectReuse(row.athleteId, row.id);
    }

    if (row.expiresAt.getTime() <= Date.now()) {
      this.logger.warn(`Refresh rejected: token ${row.id} expired`);

      throw new UnauthorizedException('invalid_refresh_token');
    }

    // Atomic revoke: of two concurrent refreshes with the same token, only one wins; the loser is treated as reuse.
    const revoked = await this.refreshTokenDb.revokeIfActive(row.id);

    if (!revoked) {
      return this.rejectReuse(row.athleteId, row.id);
    }

    const athlete = await this.athleteService.getById(row.athleteId);

    if (athlete.isBanned) {
      this.logger.warn(`Refresh refused: athlete ${row.athleteId} is banned`);

      throw new ForbiddenException('athlete_banned');
    }

    if (athlete.emailVerifiedAt == null) {
      this.logger.warn(`Refresh refused: athlete ${row.athleteId} email not verified`);

      throw new ForbiddenException('email_not_verified');
    }

    return this.issueTokens(row.athleteId);
  }

  async logout(refreshToken: string): Promise<void> {
    await this.refreshTokenDb.revokeByHash(this.tokenService.hashRefreshToken(refreshToken));
  }

  private async rejectReuse(athleteId: AthleteId, tokenId: string): Promise<never> {
    this.logger.warn(`Refresh token ${tokenId} reuse detected, revoking all tokens of athlete ${athleteId}`);
    await this.refreshTokenDb.revokeAllForAthlete(athleteId);

    throw new UnauthorizedException('invalid_refresh_token');
  }

  private async issueTokens(athleteId: AthleteId): Promise<AuthTokens> {
    const accessToken = await this.tokenService.signAccessToken(athleteId);
    const refresh = this.tokenService.createRefreshToken();

    await this.refreshTokenDb.create({ athleteId, tokenHash: refresh.hash, expiresAt: refresh.expiresAt });

    return { accessToken, refreshToken: refresh.token, expiresIn: this.tokenService.accessTtlSeconds };
  }

  private async issueVerificationEmail(
    athleteId: AthleteId,
    email: ReturnType<typeof normalizeEmail>,
    athleteName: string,
  ): Promise<void> {
    const now = new Date();
    const created = this.tokenService.createEmailVerificationToken();
    const issued = await this.tokenDb.issueToken({
      athleteId,
      tokenHash: created.hash,
      expiresAt: new Date(now.getTime() + this.config.emailVerificationTtlSeconds * 1000),
      now,
    });

    await this.notifier.send(
      emailVerificationMessage({
        to: email,
        athleteName,
        verifyUrl: `${this.config.webBaseUrl}/verify-email?token=${created.token}`,
        tokenId: issued.id,
      }),
    );
  }
}

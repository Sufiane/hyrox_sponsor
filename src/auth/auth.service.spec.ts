import { BadRequestException, ForbiddenException, Logger, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { AthleteService } from '../athletes/athlete.service';
import type { PasswordHash } from '../common/password-hash';
import { CURRENT_TOS_VERSION } from '../common/tos-version';
import type { RefreshTokenHash } from '../common/refresh-token-hash';
import type { EmailVerificationTokenHash } from '../common/email-verification-token-hash';
import { Notifier } from '../notifications/notifier';
import { AuthService } from './auth.service';
import { AuthConfig } from './auth.config';
import { EmailVerificationTokenDb } from './email-verification-token.db';
import { PasswordHasher } from './password-hasher';
import { RefreshTokenDb } from './refresh-token.db';
import { TokenService } from './token.service';

const PASSWORD = 'plaintext-password-123';
const REFRESH_TOKEN = 'plaintext-refresh-token';
const hash = 'a'.repeat(64) as RefreshTokenHash;
const newHash = 'b'.repeat(64) as RefreshTokenHash;
const verificationHash = 'c'.repeat(64) as EmailVerificationTokenHash;
const storedHash = '$argon2id$stored' as PasswordHash;
const WEB_BASE_URL = 'http://localhost:5173';

const athlete = {
  id: 'athlete-1',
  name: 'Jamie Lee',
  email: 'jamie@example.com',
  isAdult: true,
  isBanned: false,
  passwordHash: storedHash,
  emailVerifiedAt: new Date('2026-11-01T00:00:00Z'),
};

const pendingAthlete = { ...athlete, emailVerifiedAt: null };

function buildAuthConfig(): AuthConfig {
  return {
    jwtSecret: 's'.repeat(32),
    accessTtlSeconds: 900,
    refreshTtlSeconds: 3600,
    webBaseUrl: WEB_BASE_URL,
    emailVerificationTtlSeconds: 86_400,
    passwordResetTtlSeconds: 3_600,
  } as AuthConfig;
}

describe('AuthService', () => {
  let athleteService: DeepMockProxy<AthleteService>;
  let refreshTokenDb: DeepMockProxy<RefreshTokenDb>;
  let tokenService: DeepMockProxy<TokenService>;
  let hasher: DeepMockProxy<PasswordHasher>;
  let tokenDb: DeepMockProxy<EmailVerificationTokenDb>;
  let notifier: DeepMockProxy<Notifier>;
  let service: AuthService;
  let warn: MockInstance;

  beforeEach(async () => {
    athleteService = mockDeep<AthleteService>();
    refreshTokenDb = mockDeep<RefreshTokenDb>();
    tokenService = mockDeep<TokenService>();
    hasher = mockDeep<PasswordHasher>();
    tokenDb = mockDeep<EmailVerificationTokenDb>();
    notifier = mockDeep<Notifier>();
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    (tokenService as { accessTtlSeconds: number }).accessTtlSeconds = 900;
    tokenService.signAccessToken.mockResolvedValue('access-jwt');
    tokenService.createRefreshToken.mockReturnValue({
      token: 'new-refresh-token',
      hash: newHash,
      expiresAt: new Date('2026-11-01T00:00:00Z'),
    });
    tokenService.hashRefreshToken.mockReturnValue(hash);
    tokenService.createEmailVerificationToken.mockReturnValue({
      token: 'raw-verification-token',
      hash: verificationHash,
    });
    tokenService.hashEmailVerificationToken.mockReturnValue(verificationHash);
    tokenDb.issueToken.mockResolvedValue({ id: 'token-record-1' });
    hasher.hash.mockResolvedValue(storedHash);
    athleteService.assertTosAccepted.mockReturnValue(CURRENT_TOS_VERSION);

    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: AthleteService, useValue: athleteService },
        { provide: RefreshTokenDb, useValue: refreshTokenDb },
        { provide: TokenService, useValue: tokenService },
        { provide: PasswordHasher, useValue: hasher },
        { provide: AuthConfig, useValue: buildAuthConfig() },
        { provide: EmailVerificationTokenDb, useValue: tokenDb },
        { provide: Notifier, useValue: notifier },
      ],
    }).compile();
    service = moduleRef.get(AuthService);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  function loggedText(): string {
    return JSON.stringify(warn.mock.calls);
  }

  describe('signup', () => {
    const input = {
      name: 'Jamie Lee',
      email: '  Jamie@Example.com ',
      password: PASSWORD,
      adultAttested: true,
      tosVersion: CURRENT_TOS_VERSION as string | undefined,
    };

    describe('when attestation is missing', () => {
      beforeEach(() => {
        athleteService.assertAdultAttested.mockImplementation(() => {
          throw new BadRequestException('adult_attestation_required');
        });
      });

      it('propagates adult_attestation_required', async () => {
        await expect(service.signup({ ...input, adultAttested: undefined })).rejects.toThrow(
          'adult_attestation_required',
        );
      });

      it('does not hash the password', async () => {
        await service.signup({ ...input, adultAttested: undefined }).catch(() => undefined);

        expect(hasher.hash).not.toHaveBeenCalled();
      });

      it('does not send any email', async () => {
        await service.signup({ ...input, adultAttested: undefined }).catch(() => undefined);

        expect(notifier.send).not.toHaveBeenCalled();
      });
    });

    describe('when tos acceptance is rejected', () => {
      beforeEach(() => {
        athleteService.assertTosAccepted.mockImplementation(() => {
          throw new BadRequestException('tos_acceptance_required');
        });
      });

      it('propagates tos_acceptance_required', async () => {
        await expect(service.signup({ ...input, tosVersion: undefined })).rejects.toThrow('tos_acceptance_required');
      });

      it('does not hash the password', async () => {
        await service.signup({ ...input, tosVersion: undefined }).catch(() => undefined);

        expect(hasher.hash).not.toHaveBeenCalled();
      });

      it('does not register the athlete', async () => {
        await service.signup({ ...input, tosVersion: undefined }).catch(() => undefined);

        expect(athleteService.registerPending).not.toHaveBeenCalled();
      });
    });

    describe('when the email is new', () => {
      beforeEach(() => {
        athleteService.registerPending.mockResolvedValue({ outcome: 'created', athlete: pendingAthlete } as never);
      });

      it('hashes the password before registering', async () => {
        await service.signup(input);

        expect(hasher.hash).toHaveBeenCalledWith(PASSWORD);
        expect(hasher.hash.mock.invocationCallOrder[0]).toBeLessThan(
          athleteService.registerPending.mock.invocationCallOrder[0],
        );
      });

      it('registers with the normalized email and hashed password', async () => {
        await service.signup(input);

        expect(athleteService.registerPending).toHaveBeenCalledWith({
          name: 'Jamie Lee',
          email: 'jamie@example.com',
          passwordHash: storedHash,
          adultAttested: true,
          tosVersion: CURRENT_TOS_VERSION,
        });
      });

      it('never passes the plaintext password to the athlete service', async () => {
        await service.signup(input);

        expect(JSON.stringify(athleteService.registerPending.mock.calls)).not.toContain(PASSWORD);
      });

      it('issues a verification token and sends the verification email', async () => {
        await service.signup(input);

        expect(tokenDb.issueToken).toHaveBeenCalledWith(
          expect.objectContaining({ athleteId: 'athlete-1', tokenHash: verificationHash }),
        );
        expect(notifier.send).toHaveBeenCalledWith(
          expect.objectContaining({
            kind: 'athlete_email_verification',
            to: 'jamie@example.com',
            idempotencyKey: 'verify-email:token-record-1',
          }),
        );
        expect(JSON.stringify(notifier.send.mock.calls)).toContain(
          `${WEB_BASE_URL}/verify-email?token=raw-verification-token`,
        );
      });

      it('returns verification_pending without athlete or tokens', async () => {
        expect(await service.signup(input)).toEqual({ status: 'verification_pending' });
      });

      it('does not log the email', async () => {
        await service.signup(input);

        expect(loggedText()).not.toContain('jamie@example.com');
      });
    });

    describe('when the pending registration is updated', () => {
      beforeEach(() => {
        athleteService.registerPending.mockResolvedValue({
          outcome: 'pending_updated',
          athlete: pendingAthlete,
        } as never);
      });

      it('issues a verification token and sends the verification email', async () => {
        await service.signup(input);

        expect(tokenDb.issueToken).toHaveBeenCalled();
        expect(notifier.send).toHaveBeenCalledWith(expect.objectContaining({ kind: 'athlete_email_verification' }));
      });

      it('returns verification_pending', async () => {
        expect(await service.signup(input)).toEqual({ status: 'verification_pending' });
      });
    });

    describe('when the email is already verified', () => {
      beforeEach(() => {
        athleteService.registerPending.mockResolvedValue({ outcome: 'already_verified', athlete } as never);
      });

      it('does not issue a verification token', async () => {
        await service.signup(input);

        expect(tokenDb.issueToken).not.toHaveBeenCalled();
      });

      it('sends only the duplicate signup notice', async () => {
        await service.signup(input);

        expect(notifier.send).toHaveBeenCalledWith(
          expect.objectContaining({
            kind: 'athlete_signup_duplicate_notice',
            to: 'jamie@example.com',
          }),
        );
        expect(notifier.send).toHaveBeenCalledTimes(1);
      });

      it('returns verification_pending', async () => {
        expect(await service.signup(input)).toEqual({ status: 'verification_pending' });
      });
    });
  });

  describe('verifyEmail', () => {
    describe('when the token is invalid', () => {
      beforeEach(() => {
        tokenDb.consumeAndVerifyAthlete.mockResolvedValue('invalid');
      });

      it('hashes the raw token before lookup', async () => {
        await service.verifyEmail('raw-token').catch(() => undefined);

        expect(tokenService.hashEmailVerificationToken).toHaveBeenCalledWith('raw-token');
        expect(tokenDb.consumeAndVerifyAthlete).toHaveBeenCalledWith(verificationHash, expect.any(Date));
      });

      it('throws verification_token_invalid', async () => {
        await expect(service.verifyEmail('raw-token')).rejects.toThrow(BadRequestException);
        await expect(service.verifyEmail('raw-token')).rejects.toThrow('verification_token_invalid');
      });

      it('does not log the token', async () => {
        await service.verifyEmail('raw-token').catch(() => undefined);

        expect(loggedText()).not.toContain('raw-token');
      });
    });

    describe('when the athlete is banned', () => {
      beforeEach(() => {
        tokenDb.consumeAndVerifyAthlete.mockResolvedValue('athlete_banned');
      });

      it('throws athlete_banned', async () => {
        await expect(service.verifyEmail('raw-token')).rejects.toThrow(ForbiddenException);
        await expect(service.verifyEmail('raw-token')).rejects.toThrow('athlete_banned');
      });
    });

    describe('when the token verifies', () => {
      beforeEach(() => {
        tokenDb.consumeAndVerifyAthlete.mockResolvedValue('verified');
      });

      it('resolves', async () => {
        await expect(service.verifyEmail('raw-token')).resolves.toBeUndefined();
      });
    });
  });

  describe('resendVerificationEmail', () => {
    describe('when the athlete is unknown', () => {
      beforeEach(() => {
        athleteService.findByEmail.mockResolvedValue(null);
      });

      it('still returns verification_pending', async () => {
        expect(await service.resendVerificationEmail(' Jamie@Example.com ')).toEqual({
          status: 'verification_pending',
        });
      });

      it('sends no email', async () => {
        await service.resendVerificationEmail('jamie@example.com');

        expect(notifier.send).not.toHaveBeenCalled();
      });

      it('looks the athlete up by normalized email', async () => {
        await service.resendVerificationEmail(' Jamie@Example.com ');

        expect(athleteService.findByEmail).toHaveBeenCalledWith('jamie@example.com');
      });
    });

    describe('when the athlete is already verified', () => {
      beforeEach(() => {
        athleteService.findByEmail.mockResolvedValue(athlete as never);
      });

      it('still returns verification_pending', async () => {
        expect(await service.resendVerificationEmail('jamie@example.com')).toEqual({
          status: 'verification_pending',
        });
      });

      it('sends no email', async () => {
        await service.resendVerificationEmail('jamie@example.com');

        expect(notifier.send).not.toHaveBeenCalled();
      });
    });

    describe('when the athlete is banned', () => {
      beforeEach(() => {
        athleteService.findByEmail.mockResolvedValue({ ...pendingAthlete, isBanned: true } as never);
      });

      it('sends no email', async () => {
        await service.resendVerificationEmail('jamie@example.com');

        expect(notifier.send).not.toHaveBeenCalled();
      });
    });

    describe('when the athlete is pending and no token was sent', () => {
      beforeEach(() => {
        athleteService.findByEmail.mockResolvedValue(pendingAthlete as never);
        tokenDb.findLatestCreatedAt.mockResolvedValue(null);
      });

      it('issues a token and sends the verification email', async () => {
        await service.resendVerificationEmail('jamie@example.com');

        expect(tokenDb.issueToken).toHaveBeenCalledWith(expect.objectContaining({ athleteId: 'athlete-1' }));
        expect(notifier.send).toHaveBeenCalledWith(expect.objectContaining({ kind: 'athlete_email_verification' }));
      });
    });

    describe('when the latest token is inside the cooldown', () => {
      beforeEach(() => {
        athleteService.findByEmail.mockResolvedValue(pendingAthlete as never);
        tokenDb.findLatestCreatedAt.mockResolvedValue(new Date(Date.now() - 1_000));
      });

      it('still returns verification_pending', async () => {
        expect(await service.resendVerificationEmail('jamie@example.com')).toEqual({
          status: 'verification_pending',
        });
      });

      it('sends no email', async () => {
        await service.resendVerificationEmail('jamie@example.com');

        expect(notifier.send).not.toHaveBeenCalled();
      });
    });

    describe('when the latest token predates the cooldown', () => {
      beforeEach(() => {
        athleteService.findByEmail.mockResolvedValue(pendingAthlete as never);
        tokenDb.findLatestCreatedAt.mockResolvedValue(new Date(Date.now() - 61_000));
      });

      it('issues a token and sends the verification email', async () => {
        await service.resendVerificationEmail('jamie@example.com');

        expect(notifier.send).toHaveBeenCalledWith(expect.objectContaining({ kind: 'athlete_email_verification' }));
      });
    });
  });

  describe('login', () => {
    const input = { email: 'Jamie@example.com', password: PASSWORD };

    describe('when the athlete is unknown', () => {
      beforeEach(() => {
        athleteService.findByEmail.mockResolvedValue(null);
      });

      it('throws invalid_credentials', async () => {
        await expect(service.login(input)).rejects.toThrow(UnauthorizedException);
        await expect(service.login(input)).rejects.toThrow('invalid_credentials');
      });

      it('verifies against the dummy hash', async () => {
        await service.login(input).catch(() => undefined);

        expect(hasher.verifyDummy).toHaveBeenCalledWith(PASSWORD);
      });

      it('does not log the email', async () => {
        await service.login(input).catch(() => undefined);

        expect(loggedText()).not.toContain('jamie@example.com');
      });
    });

    describe('when the password is wrong', () => {
      beforeEach(() => {
        athleteService.findByEmail.mockResolvedValue(pendingAthlete as never);
        hasher.verify.mockResolvedValue(false);
      });

      it('throws invalid_credentials', async () => {
        await expect(service.login(input)).rejects.toThrow('invalid_credentials');
      });

      it('logs the athlete id without the password', async () => {
        await service.login(input).catch(() => undefined);

        expect(loggedText()).toContain('athlete-1');
        expect(loggedText()).not.toContain(PASSWORD);
      });
    });

    describe('when the athlete is banned', () => {
      beforeEach(() => {
        athleteService.findByEmail.mockResolvedValue({ ...pendingAthlete, isBanned: true } as never);
        hasher.verify.mockResolvedValue(true);
      });

      it('throws athlete_banned', async () => {
        await expect(service.login(input)).rejects.toThrow(ForbiddenException);
        await expect(service.login(input)).rejects.toThrow('athlete_banned');
      });

      it('issues no tokens', async () => {
        await service.login(input).catch(() => undefined);

        expect(tokenService.signAccessToken).not.toHaveBeenCalled();
      });
    });

    describe('when the email is not verified', () => {
      beforeEach(() => {
        athleteService.findByEmail.mockResolvedValue(pendingAthlete as never);
        hasher.verify.mockResolvedValue(true);
      });

      it('throws email_not_verified', async () => {
        await expect(service.login(input)).rejects.toThrow(ForbiddenException);
        await expect(service.login(input)).rejects.toThrow('email_not_verified');
      });

      it('issues no tokens', async () => {
        await service.login(input).catch(() => undefined);

        expect(tokenService.signAccessToken).not.toHaveBeenCalled();
      });
    });

    describe('when the credentials are valid', () => {
      beforeEach(() => {
        athleteService.findByEmail.mockResolvedValue(athlete as never);
        hasher.verify.mockResolvedValue(true);
      });

      it('looks the athlete up by normalized email', async () => {
        await service.login(input);

        expect(athleteService.findByEmail).toHaveBeenCalledWith('jamie@example.com');
      });

      it('returns the public athlete and a token pair', async () => {
        expect(await service.login(input)).toEqual({
          athlete: {
            id: 'athlete-1',
            name: 'Jamie Lee',
            email: 'jamie@example.com',
            isAdult: true,
            emailVerified: true,
          },
          accessToken: 'access-jwt',
          refreshToken: 'new-refresh-token',
          expiresIn: 900,
        });
      });
    });
  });

  describe('refresh', () => {
    const activeRow = {
      id: 'token-1',
      athleteId: 'athlete-1',
      tokenHash: hash,
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
    };

    describe('when the token is unknown', () => {
      beforeEach(() => {
        refreshTokenDb.findByHash.mockResolvedValue(null);
      });

      it('throws invalid_refresh_token', async () => {
        await expect(service.refresh(REFRESH_TOKEN)).rejects.toThrow(UnauthorizedException);
        await expect(service.refresh(REFRESH_TOKEN)).rejects.toThrow('invalid_refresh_token');
      });

      it('does not log the token', async () => {
        await service.refresh(REFRESH_TOKEN).catch(() => undefined);

        expect(loggedText()).not.toContain(REFRESH_TOKEN);
      });
    });

    describe('when the token was already revoked', () => {
      beforeEach(() => {
        refreshTokenDb.findByHash.mockResolvedValue({ ...activeRow, revokedAt: new Date() } as never);
      });

      it('throws invalid_refresh_token', async () => {
        await expect(service.refresh(REFRESH_TOKEN)).rejects.toThrow('invalid_refresh_token');
      });

      it('revokes all tokens of the athlete', async () => {
        await service.refresh(REFRESH_TOKEN).catch(() => undefined);

        expect(refreshTokenDb.revokeAllForAthlete).toHaveBeenCalledWith('athlete-1');
      });
    });

    describe('when the token is expired', () => {
      beforeEach(() => {
        refreshTokenDb.findByHash.mockResolvedValue({ ...activeRow, expiresAt: new Date(Date.now() - 1) } as never);
      });

      it('throws invalid_refresh_token', async () => {
        await expect(service.refresh(REFRESH_TOKEN)).rejects.toThrow('invalid_refresh_token');
      });

      it('does not rotate', async () => {
        await service.refresh(REFRESH_TOKEN).catch(() => undefined);

        expect(refreshTokenDb.revokeIfActive).not.toHaveBeenCalled();
      });
    });

    describe('when the revoke race is lost', () => {
      beforeEach(() => {
        refreshTokenDb.findByHash.mockResolvedValue(activeRow as never);
        refreshTokenDb.revokeIfActive.mockResolvedValue(false);
      });

      it('throws invalid_refresh_token', async () => {
        await expect(service.refresh(REFRESH_TOKEN)).rejects.toThrow('invalid_refresh_token');
      });

      it('revokes all tokens of the athlete', async () => {
        await service.refresh(REFRESH_TOKEN).catch(() => undefined);

        expect(refreshTokenDb.revokeAllForAthlete).toHaveBeenCalledWith('athlete-1');
      });
    });

    describe('when the athlete is banned', () => {
      beforeEach(() => {
        refreshTokenDb.findByHash.mockResolvedValue(activeRow as never);
        refreshTokenDb.revokeIfActive.mockResolvedValue(true);
        athleteService.getById.mockResolvedValue({ ...athlete, isBanned: true } as never);
      });

      it('throws athlete_banned', async () => {
        await expect(service.refresh(REFRESH_TOKEN)).rejects.toThrow(ForbiddenException);
        await expect(service.refresh(REFRESH_TOKEN)).rejects.toThrow('athlete_banned');
      });

      it('issues no new tokens', async () => {
        await service.refresh(REFRESH_TOKEN).catch(() => undefined);

        expect(refreshTokenDb.create).not.toHaveBeenCalled();
      });
    });

    describe('when the email is not verified', () => {
      beforeEach(() => {
        refreshTokenDb.findByHash.mockResolvedValue(activeRow as never);
        refreshTokenDb.revokeIfActive.mockResolvedValue(true);
        athleteService.getById.mockResolvedValue(pendingAthlete as never);
      });

      it('throws email_not_verified', async () => {
        await expect(service.refresh(REFRESH_TOKEN)).rejects.toThrow(ForbiddenException);
        await expect(service.refresh(REFRESH_TOKEN)).rejects.toThrow('email_not_verified');
      });

      it('issues no new tokens', async () => {
        await service.refresh(REFRESH_TOKEN).catch(() => undefined);

        expect(refreshTokenDb.create).not.toHaveBeenCalled();
      });
    });

    describe('when the token is valid', () => {
      beforeEach(() => {
        refreshTokenDb.findByHash.mockResolvedValue(activeRow as never);
        refreshTokenDb.revokeIfActive.mockResolvedValue(true);
        athleteService.getById.mockResolvedValue(athlete as never);
      });

      it('returns a new token pair', async () => {
        expect(await service.refresh(REFRESH_TOKEN)).toEqual({
          accessToken: 'access-jwt',
          refreshToken: 'new-refresh-token',
          expiresIn: 900,
        });
      });

      it('revokes the old row before creating the new one', async () => {
        await service.refresh(REFRESH_TOKEN);

        const revokeOrder = refreshTokenDb.revokeIfActive.mock.invocationCallOrder[0];
        const createOrder = refreshTokenDb.create.mock.invocationCallOrder[0];

        expect(revokeOrder).toBeLessThan(createOrder);
      });
    });
  });

  describe('logout', () => {
    describe('when called with a token', () => {
      it('revokes by the token hash', async () => {
        await service.logout(REFRESH_TOKEN);

        expect(refreshTokenDb.revokeByHash).toHaveBeenCalledWith(hash);
      });
    });

    describe('when the token is unknown', () => {
      it('still resolves', async () => {
        refreshTokenDb.revokeByHash.mockResolvedValue(undefined);

        await expect(service.logout(REFRESH_TOKEN)).resolves.toBeUndefined();
      });
    });
  });
});

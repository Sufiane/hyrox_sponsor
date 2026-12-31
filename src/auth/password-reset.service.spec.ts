import { BadRequestException, Logger } from '@nestjs/common';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { AthleteService } from '../athletes/athlete.service';
import type { AthleteId } from '../common/ids';
import { passwordHash, type PasswordHash } from '../common/password-hash';
import { hashPasswordResetToken } from '../common/password-reset-token';
import { Notifier } from '../notifications/notifier';
import { AuthConfig } from './auth.config';
import { PasswordHasher } from './password-hasher';
import { PasswordResetService } from './password-reset.service';
import { PasswordResetTokenDb } from './password-reset-token.db';

const WEB_BASE_URL = 'http://localhost:5173';
const newPasswordHash: PasswordHash = passwordHash('$argon2id$new');
const athleteId = 'athlete-1' as AthleteId;
const eligibleAthlete = {
  id: athleteId,
  name: 'Jamie Lee',
  email: 'jamie@example.com',
  isBanned: false,
  emailVerifiedAt: new Date('2026-11-01T00:00:00Z'),
};

function buildAuthConfig(): AuthConfig {
  return { webBaseUrl: WEB_BASE_URL, passwordResetTtlSeconds: 3_600 } as AuthConfig;
}

describe('PasswordResetService', () => {
  const now = new Date('2026-12-31T12:00:00Z');
  let athleteService: DeepMockProxy<AthleteService>;
  let tokenDb: DeepMockProxy<PasswordResetTokenDb>;
  let hasher: DeepMockProxy<PasswordHasher>;
  let notifier: DeepMockProxy<Notifier>;
  let service: PasswordResetService;
  let error: ReturnType<typeof vi.spyOn>;

  async function request(email = 'jamie@example.com'): Promise<unknown> {
    const promise = service.requestReset(email);

    await vi.advanceTimersByTimeAsync(400);

    return promise;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    athleteService = mockDeep<AthleteService>();
    tokenDb = mockDeep<PasswordResetTokenDb>();
    hasher = mockDeep<PasswordHasher>();
    notifier = mockDeep<Notifier>();
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    athleteService.findByEmail.mockResolvedValue(eligibleAthlete as never);
    tokenDb.findLatestCreatedAt.mockResolvedValue(null);
    tokenDb.issueToken.mockResolvedValue({ id: 'token-1' });
    notifier.send.mockResolvedValue(undefined);
    hasher.hash.mockResolvedValue(newPasswordHash);
    service = new PasswordResetService(athleteService, tokenDb, hasher, notifier, buildAuthConfig());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('requestReset', () => {
    describe('when the athlete is eligible', () => {
      it('issues a token, sends one mail and returns the neutral result', async () => {
        const result = await request();

        expect(result).toEqual({ status: 'password_reset_requested' });
        expect(tokenDb.issueToken).toHaveBeenCalledWith(
          expect.objectContaining({ athleteId, expiresAt: new Date(now.getTime() + 3_600_000) }),
        );
        expect(notifier.send).toHaveBeenCalledTimes(1);

        const message = notifier.send.mock.calls[0][0];

        expect(message.to).toBe('jamie@example.com');
        expect(message.kind).toBe('athlete_password_reset');
        expect(message.text).toContain(`${WEB_BASE_URL}/reset-password?token=`);
      });

      it('stores the hash of the token that is mailed', async () => {
        await request();

        const issued = tokenDb.issueToken.mock.calls[0][0];
        const text = notifier.send.mock.calls[0][0].text;
        const token = /token=([A-Za-z0-9_-]+)/.exec(text)?.[1] ?? '';

        expect(issued.tokenHash).toBe(hashPasswordResetToken(token));
      });
    });

    describe.each([
      ['no athlete exists', null],
      ['the athlete is unverified', { ...eligibleAthlete, emailVerifiedAt: null }],
      ['the athlete is banned', { ...eligibleAthlete, isBanned: true }],
    ])('when %s', (_title, athlete) => {
      it('neither issues nor sends and returns the same result', async () => {
        athleteService.findByEmail.mockResolvedValue(athlete as never);

        const result = await request();

        expect(result).toEqual({ status: 'password_reset_requested' });
        expect(tokenDb.issueToken).not.toHaveBeenCalled();
        expect(notifier.send).not.toHaveBeenCalled();
      });
    });

    describe('when the latest token is under 60_000 ms old', () => {
      it('neither issues nor sends', async () => {
        tokenDb.findLatestCreatedAt.mockResolvedValue(new Date(now.getTime() - 59_999));

        const result = await request();

        expect(result).toEqual({ status: 'password_reset_requested' });
        expect(tokenDb.issueToken).not.toHaveBeenCalled();
        expect(notifier.send).not.toHaveBeenCalled();
      });
    });

    describe('when the latest token is 60_000 ms old or more', () => {
      it('issues and sends', async () => {
        tokenDb.findLatestCreatedAt.mockResolvedValue(new Date(now.getTime() - 60_000));

        await request();

        expect(tokenDb.issueToken).toHaveBeenCalledTimes(1);
        expect(notifier.send).toHaveBeenCalledTimes(1);
      });
    });

    describe('when the mailer rejects', () => {
      it('still resolves with the neutral result and logs the error', async () => {
        notifier.send.mockRejectedValue(new Error('smtp down'));

        const result = await request();

        expect(result).toEqual({ status: 'password_reset_requested' });
        expect(error).toHaveBeenCalledTimes(1);
      });
    });

    describe('when the work is instant', () => {
      it('does not resolve before 400 ms', async () => {
        let settled = false;
        const promise = service.requestReset('jamie@example.com').then(() => {
          settled = true;
        });

        await vi.advanceTimersByTimeAsync(399);
        expect(settled).toBe(false);

        await vi.advanceTimersByTimeAsync(1);
        await promise;
        expect(settled).toBe(true);
      });
    });
  });

  describe('confirmReset', () => {
    describe('when the db returns reset', () => {
      it('hashes the password, consumes the token and resolves', async () => {
        tokenDb.consumeAndResetPassword.mockResolvedValue({ outcome: 'reset', athleteId });

        await expect(service.confirmReset('raw-token', 'a-new-password')).resolves.toBeUndefined();
        expect(hasher.hash).toHaveBeenCalledWith('a-new-password');
        expect(tokenDb.consumeAndResetPassword).toHaveBeenCalledWith({
          tokenHash: hashPasswordResetToken('raw-token'),
          passwordHash: newPasswordHash,
          now,
        });
      });

      it('hashes the password before touching the db', async () => {
        tokenDb.consumeAndResetPassword.mockResolvedValue({ outcome: 'reset', athleteId });

        await service.confirmReset('raw-token', 'a-new-password');

        expect(hasher.hash.mock.invocationCallOrder[0]).toBeLessThan(
          tokenDb.consumeAndResetPassword.mock.invocationCallOrder[0],
        );
      });
    });

    describe.each([
      ['invalid', { outcome: 'invalid' as const }],
      ['athlete_banned', { outcome: 'athlete_banned' as const, athleteId }],
    ])('when the db returns %s', (_title, outcome) => {
      it('throws password_reset_token_invalid', async () => {
        tokenDb.consumeAndResetPassword.mockResolvedValue(outcome);

        const result = service.confirmReset('raw-token', 'a-new-password');

        await expect(result).rejects.toThrow(BadRequestException);
        await expect(result).rejects.toThrow('password_reset_token_invalid');
      });
    });
  });
});

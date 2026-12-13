import { Logger } from '@nestjs/common';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { BidderRecoveryTokenHash } from '../../../common/bidder-recovery-token-hash';
import type { Notifier } from '../../../notifications/notifier';
import type { BidderRecoveryConfig } from '../../bidder-recovery.config';
import type { BidderRecoveryTokenService } from '../../bidder-recovery-token.service';
import { RequestBidderRecoveryUsecase } from './request-bidder-recovery.usecase';
import type { RequestBidderRecoveryUsecaseDb } from './request-bidder-recovery.usecase.db';

describe('RequestBidderRecoveryUsecase', () => {
  const now = new Date('2026-12-12T10:00:00Z');
  const hash = 'a'.repeat(64) as BidderRecoveryTokenHash;
  const config = { ttlSeconds: 900, webBaseUrl: 'https://app.example.com' } as BidderRecoveryConfig;
  let db: DeepMockProxy<RequestBidderRecoveryUsecaseDb>;
  let tokens: DeepMockProxy<BidderRecoveryTokenService>;
  let notifier: DeepMockProxy<Notifier>;
  let warn: ReturnType<typeof vi.spyOn>;
  let usecase: RequestBidderRecoveryUsecase;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    db = mockDeep<RequestBidderRecoveryUsecaseDb>();
    tokens = mockDeep<BidderRecoveryTokenService>();
    notifier = mockDeep<Notifier>();
    tokens.create.mockReturnValue({ token: 'raw-token', hash });
    db.findByEmail.mockResolvedValue({ id: 'bidder-1', defaultPaymentMethodId: 'pm_1' });
    db.findLatestCreatedAt.mockResolvedValue(null);
    db.countCreatedSince.mockResolvedValue(0);
    db.issueToken.mockResolvedValue({ id: 'row-1' });
    notifier.send.mockResolvedValue(undefined);
    usecase = new RequestBidderRecoveryUsecase(db, tokens, config, notifier);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function expectNothingIssuedOrSent(): void {
    expect(db.issueToken).not.toHaveBeenCalled();
    expect(notifier.send).not.toHaveBeenCalled();
  }

  describe('when no bidder has the email', () => {
    it('issues nothing and sends nothing', async () => {
      db.findByEmail.mockResolvedValue(null);

      await usecase.execute({ email: 'jamie@x.com' });

      expectNothingIssuedOrSent();
    });
  });

  describe('when the bidder has no saved card', () => {
    it('issues nothing and sends nothing', async () => {
      db.findByEmail.mockResolvedValue({ id: 'bidder-1', defaultPaymentMethodId: null });

      await usecase.execute({ email: 'jamie@x.com' });

      expectNothingIssuedOrSent();
    });
  });

  describe('when a token was created less than 60 seconds ago', () => {
    it('issues nothing and sends nothing', async () => {
      db.findLatestCreatedAt.mockResolvedValue(new Date(now.getTime() - 59_000));

      await usecase.execute({ email: 'jamie@x.com' });

      expectNothingIssuedOrSent();
    });
  });

  describe('when the last token is exactly 60 seconds old', () => {
    it('issues a token', async () => {
      db.findLatestCreatedAt.mockResolvedValue(new Date(now.getTime() - 60_000));

      await usecase.execute({ email: 'jamie@x.com' });

      expect(db.issueToken).toHaveBeenCalledTimes(1);
    });
  });

  describe('when 5 tokens were created in the last hour', () => {
    it('issues nothing and sends nothing', async () => {
      db.countCreatedSince.mockResolvedValue(5);

      await usecase.execute({ email: 'jamie@x.com' });

      expect(db.countCreatedSince).toHaveBeenCalledWith('bidder-1', new Date(now.getTime() - 3_600_000));
      expectNothingIssuedOrSent();
    });
  });

  describe('when the bidder has a saved card', () => {
    it('looks the bidder up by the normalized email', async () => {
      await usecase.execute({ email: '  Jamie@X.com ' });

      expect(db.findByEmail).toHaveBeenCalledWith('jamie@x.com');
    });

    it('issues a token expiring after the configured ttl', async () => {
      await usecase.execute({ email: 'jamie@x.com' });

      expect(db.issueToken).toHaveBeenCalledWith({
        bidderId: 'bidder-1',
        tokenHash: hash,
        expiresAt: new Date(now.getTime() + 900_000),
        now,
      });
    });

    it('sends the recovery message with the link, the token row id and the bidder email', async () => {
      await usecase.execute({ email: 'Jamie@x.com' });

      expect(notifier.send).toHaveBeenCalledTimes(1);
      const message = notifier.send.mock.calls[0][0];
      expect(message.kind).toBe('bidder_recovery_link');
      expect(message.to).toBe('jamie@x.com');
      expect(message.idempotencyKey).toBe('bidder-recovery:row-1');
      expect(message.text).toContain('https://app.example.com/bidder/recover?token=raw-token');
      expect(message.text).toContain('15 minutes');
    });

    it('does not wait for the send', async () => {
      notifier.send.mockReturnValue(new Promise<void>(() => undefined));

      await expect(usecase.execute({ email: 'jamie@x.com' })).resolves.toBeUndefined();
    });

    describe('when the send rejects', () => {
      beforeEach(() => {
        notifier.send.mockRejectedValue(new Error('smtp down for jamie@x.com raw-token'));
      });

      it('does not throw and logs a warning without the token or email', async () => {
        await expect(usecase.execute({ email: 'jamie@x.com' })).resolves.toBeUndefined();
        await vi.advanceTimersByTimeAsync(0);

        expect(warn).toHaveBeenCalledTimes(1);
        const logged = String(warn.mock.calls[0][0]);
        expect(logged).not.toContain('raw-token');
        expect(logged).not.toContain('jamie@x.com');
        expect(logged).toContain('row-1');
      });
    });
  });
});

import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { normalizeEmail } from '../../../common/email';
import { auctionId } from '../../../common/ids';
import { ianaTimezone } from '../../../common/iana-timezone';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { Notifier } from '../../../notifications/notifier';
import { ReviewProofNotifier } from './review-proof-notifier';
import type { ReviewNotifyContext, ReviewProofUsecaseDb } from './review-proof.usecase.db';

const reviewedAt = new Date('2026-11-08T10:00:00Z');
const base = { auctionId: auctionId('auction-1'), reason: '', reviewedAt };

function target(overrides: Partial<ReviewNotifyContext> = {}): ReviewNotifyContext {
  return {
    zone: 'LEFT_PEC',
    raceName: 'Hyrox London',
    raceTimezone: ianaTimezone('Europe/London'),
    proofDeadlineAt: new Date('2026-11-09T18:00:00Z'),
    athleteName: 'Alex Runner',
    athleteEmail: normalizeEmail('alex@example.com'),
    bidderEmail: normalizeEmail('bidder@example.com'),
    ...overrides,
  };
}

describe('ReviewProofNotifier', () => {
  let notifier: DeepMockProxy<Notifier>;
  let db: DeepMockProxy<ReviewProofUsecaseDb>;
  let reviewNotifier: ReviewProofNotifier;
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    notifier = mockDeep<Notifier>();
    db = mockDeep<ReviewProofUsecaseDb>();
    db.findNotifyContext.mockResolvedValue(target());
    const config = { get: vi.fn().mockReturnValue('https://app.example.com') };
    reviewNotifier = new ReviewProofNotifier(
      notifier,
      db,
      config as unknown as ConfigService<EnvironmentVariables, true>,
    );
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('when approved', () => {
    it('sends the athlete and the bidder message', async () => {
      await reviewNotifier.notify({ ...base, decision: 'APPROVE' });

      expect(notifier.send.mock.calls.map(([message]) => message.kind)).toEqual([
        'proof_approved_athlete',
        'proof_approved_bidder',
      ]);
    });
  });

  describe('when rejected', () => {
    it('sends the athlete only, with the reason', async () => {
      await reviewNotifier.notify({ ...base, decision: 'REJECT', reason: 'blurry' });

      expect(notifier.send).toHaveBeenCalledTimes(1);
      expect(notifier.send).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'proof_rejected_athlete',
          to: 'alex@example.com',
          idempotencyKey: `auction-1:${reviewedAt.getTime()}:proof_rejected_athlete`,
          text: expect.stringContaining('Reason: blurry'),
        }),
      );
    });
  });

  describe('when the context is missing', () => {
    it('sends nothing and warns', async () => {
      db.findNotifyContext.mockResolvedValue(null);

      await reviewNotifier.notify({ ...base, decision: 'APPROVE' });

      expect(notifier.send).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalled();
    });
  });

  describe('when the athlete send throws', () => {
    it('still sends the bidder message', async () => {
      notifier.send.mockRejectedValueOnce(new Error('alex@example.com is bad'));

      await reviewNotifier.notify({ ...base, decision: 'APPROVE' });

      expect(notifier.send).toHaveBeenCalledTimes(2);
      expect(notifier.send).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'proof_approved_bidder' }));
    });
  });

  describe('when sending throws', () => {
    it('resolves without logging the recipient', async () => {
      notifier.send.mockRejectedValue(new Error('alex@example.com is bad'));

      await expect(reviewNotifier.notify({ ...base, decision: 'APPROVE' })).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalledWith(expect.not.stringContaining('alex@example.com'));
    });
  });
});

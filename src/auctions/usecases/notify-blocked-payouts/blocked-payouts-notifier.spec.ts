import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { normalizeEmail } from '../../../common/email';
import { raceEntryId } from '../../../common/ids';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { Notifier } from '../../../notifications/notifier';
import { BlockedPayoutsNotifier, type BlockedTarget } from './blocked-payouts-notifier';

const WEB_BASE_URL = 'http://localhost:5173';

function target(): BlockedTarget {
  return {
    raceEntryId: raceEntryId('entry-1'),
    raceName: 'Hyrox London',
    athlete: { name: 'Alex Runner', email: normalizeEmail('alex@example.com') },
    sent: 0,
    approvedAt: [new Date('2026-12-01T00:00:00Z')],
    waitingCount: 1,
  };
}

describe('BlockedPayoutsNotifier', () => {
  let notifier: DeepMockProxy<Notifier>;
  let blockedNotifier: BlockedPayoutsNotifier;
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    notifier = mockDeep<Notifier>();
    notifier.send.mockResolvedValue(undefined);
    const config = { get: vi.fn().mockReturnValue(WEB_BASE_URL) } as unknown as ConfigService<
      EnvironmentVariables,
      true
    >;
    blockedNotifier = new BlockedPayoutsNotifier(notifier, config);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('when the send succeeds', () => {
    it('returns true', async () => {
      await expect(blockedNotifier.notifyBlocked(target(), 1, 1)).resolves.toBe(true);
    });

    it('sends the reminder for the slot', async () => {
      await blockedNotifier.notifyBlocked(target(), 2, 8);

      expect(notifier.send).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'payout_setup_reminder',
          to: 'alex@example.com',
          idempotencyKey: 'entry-1:payout_setup_reminder:2',
          text: expect.stringContaining('approved 8 days ago'),
        }),
      );
    });
  });

  describe('when the send throws', () => {
    beforeEach(() => {
      notifier.send.mockRejectedValue(new Error('provider said alex@example.com is bad'));
    });

    it('swallows the error and returns false', async () => {
      await expect(blockedNotifier.notifyBlocked(target(), 1, 1)).resolves.toBe(false);
    });

    it('logs a warning without the recipient', async () => {
      await blockedNotifier.notifyBlocked(target(), 1, 1);

      expect(warn).toHaveBeenCalledWith('Race entry entry-1 payout reminder skipped: Error');
    });
  });

  describe('notifyStaffNudge', () => {
    const nudgedAt = new Date('2026-12-22T10:00:00Z');

    describe('when the send succeeds', () => {
      it('returns true and sends the staff variant', async () => {
        await expect(blockedNotifier.notifyStaffNudge(target(), 40, nudgedAt)).resolves.toBe(true);

        expect(notifier.send).toHaveBeenCalledWith(
          expect.objectContaining({
            kind: 'payout_setup_reminder',
            to: 'alex@example.com',
            idempotencyKey: `entry-1:payout_setup_reminder:staff:${nudgedAt.getTime()}`,
            text: expect.stringContaining('approved 40 days ago'),
          }),
        );
      });
    });

    describe('when the send throws', () => {
      beforeEach(() => {
        notifier.send.mockRejectedValue(new Error('provider said alex@example.com is bad'));
      });

      it('returns false', async () => {
        await expect(blockedNotifier.notifyStaffNudge(target(), 40, nudgedAt)).resolves.toBe(false);
      });

      it('logs the class name only', async () => {
        await blockedNotifier.notifyStaffNudge(target(), 40, nudgedAt);

        expect(warn).toHaveBeenCalledWith('Race entry entry-1 staff payout nudge skipped: Error');
      });
    });
  });
});

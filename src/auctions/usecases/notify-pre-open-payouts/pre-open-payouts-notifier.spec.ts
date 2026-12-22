import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { normalizeEmail } from '../../../common/email';
import { raceEntryId } from '../../../common/ids';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { Notifier } from '../../../notifications/notifier';
import { PreOpenPayoutsNotifier, type PreOpenTarget } from './pre-open-payouts-notifier';

const WEB_BASE_URL = 'http://localhost:5173';
const HOUR_MILLIS = 3_600_000;
const now = new Date('2026-12-22T06:00:00Z');

function target(opensAt: Date = new Date(now.getTime() + 40 * HOUR_MILLIS)): PreOpenTarget {
  return {
    raceEntryId: raceEntryId('entry-1'),
    raceName: 'Hyrox London',
    athlete: { name: 'Alex Runner', email: normalizeEmail('alex@example.com') },
    opensAt,
  };
}

describe('PreOpenPayoutsNotifier', () => {
  let notifier: DeepMockProxy<Notifier>;
  let preOpenNotifier: PreOpenPayoutsNotifier;
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    notifier = mockDeep<Notifier>();
    notifier.send.mockResolvedValue(undefined);
    const config = { get: vi.fn().mockReturnValue(WEB_BASE_URL) } as unknown as ConfigService<
      EnvironmentVariables,
      true
    >;
    preOpenNotifier = new PreOpenPayoutsNotifier(notifier, config);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('when the send succeeds', () => {
    it('returns true', async () => {
      await expect(preOpenNotifier.notifyPreOpen(target(), now)).resolves.toBe(true);
    });

    it('sends the nudge with the payouts link', async () => {
      await preOpenNotifier.notifyPreOpen(target(), now);

      expect(notifier.send).toHaveBeenCalledTimes(1);
      expect(notifier.send).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'payout_setup_nudge',
          to: 'alex@example.com',
          text: expect.stringContaining('http://localhost:5173/account/payouts'),
        }),
      );
    });
  });

  describe('when the auctions open in 40 hours', () => {
    it('rounds the days up to 2', async () => {
      await preOpenNotifier.notifyPreOpen(target(), now);

      expect(notifier.send).toHaveBeenCalledWith(
        expect.objectContaining({ text: expect.stringContaining('about 2 days') }),
      );
    });
  });

  describe('when the auctions open in under a day', () => {
    it('says about 1 day', async () => {
      await preOpenNotifier.notifyPreOpen(target(new Date(now.getTime() + HOUR_MILLIS)), now);

      expect(notifier.send).toHaveBeenCalledWith(
        expect.objectContaining({ text: expect.stringContaining('about 1 day.') }),
      );
    });
  });

  describe('when the opening instant is not after now', () => {
    it('still says at least 1 day', async () => {
      await preOpenNotifier.notifyPreOpen(target(now), now);

      expect(notifier.send).toHaveBeenCalledWith(
        expect.objectContaining({ text: expect.stringContaining('about 1 day.') }),
      );
    });
  });

  describe('when the send throws', () => {
    beforeEach(() => {
      notifier.send.mockRejectedValue(new Error('provider said alex@example.com is bad'));
    });

    it('swallows the error and returns false', async () => {
      await expect(preOpenNotifier.notifyPreOpen(target(), now)).resolves.toBe(false);
    });

    it('logs a warning without the recipient', async () => {
      await preOpenNotifier.notifyPreOpen(target(), now);

      expect(warn).toHaveBeenCalledWith('Race entry entry-1 pre-open nudge skipped: Error');
    });
  });
});

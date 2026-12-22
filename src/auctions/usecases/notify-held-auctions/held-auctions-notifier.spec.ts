import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { normalizeEmail } from '../../../common/email';
import { raceEntryId } from '../../../common/ids';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { Notifier } from '../../../notifications/notifier';
import { HeldAuctionsNotifier, type HeldTarget } from './held-auctions-notifier';

const WEB_BASE_URL = 'http://localhost:5173';

function target(): HeldTarget {
  return {
    raceEntryId: raceEntryId('entry-1'),
    raceName: 'Hyrox London',
    athlete: {
      name: 'Alex Runner',
      email: normalizeEmail('alex@example.com'),
    },
  };
}

describe('HeldAuctionsNotifier', () => {
  let notifier: DeepMockProxy<Notifier>;
  let heldNotifier: HeldAuctionsNotifier;
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    notifier = mockDeep<Notifier>();
    notifier.send.mockResolvedValue(undefined);
    const config = { get: vi.fn().mockReturnValue(WEB_BASE_URL) } as unknown as ConfigService<
      EnvironmentVariables,
      true
    >;
    heldNotifier = new HeldAuctionsNotifier(notifier, config);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('when the send succeeds', () => {
    it('returns true', async () => {
      await expect(heldNotifier.notifyHeld(target())).resolves.toBe(true);
    });

    it('sends the hold message with the payouts link', async () => {
      await heldNotifier.notifyHeld(target());

      expect(notifier.send).toHaveBeenCalledTimes(1);
      expect(notifier.send).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'auction_waiting_for_payouts',
          to: 'alex@example.com',
          text: expect.stringContaining('http://localhost:5173/account/payouts'),
        }),
      );
    });
  });

  describe('when the send throws', () => {
    beforeEach(() => {
      notifier.send.mockRejectedValue(new Error('provider said alex@example.com is bad'));
    });

    it('swallows the error and returns false', async () => {
      await expect(heldNotifier.notifyHeld(target())).resolves.toBe(false);
    });

    it('logs a warning without the recipient', async () => {
      await heldNotifier.notifyHeld(target());

      expect(warn).toHaveBeenCalledWith('Race entry entry-1 hold notification skipped: Error');
    });
  });
});

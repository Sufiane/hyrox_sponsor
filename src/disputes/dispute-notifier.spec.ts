import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { normalizeEmail } from '../common/email';
import { auctionId, disputeId } from '../common/ids';
import { cents } from '../common/money';
import type { EnvironmentVariables } from '../config/env.validation';
import { Notifier } from '../notifications/notifier';
import { DisputeNotifier, type DisputeResolvedInput } from './dispute-notifier';

const input: DisputeResolvedInput = {
  disputeId: disputeId('dispute-1'),
  auctionId: auctionId('auction-1'),
  zone: 'LEFT_PEC',
  raceName: 'Hyrox London',
  bidderEmail: normalizeEmail('bidder@example.com'),
  athleteEmail: normalizeEmail('alex@example.com'),
  athleteName: 'Alex Runner',
  amountCents: cents(15_000),
  resolutionNotes: null,
};

describe('DisputeNotifier', () => {
  let notifier: DeepMockProxy<Notifier>;
  let disputeNotifier: DisputeNotifier;
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    notifier = mockDeep<Notifier>();
    const config = { get: vi.fn().mockReturnValue('https://app.example.com') };
    disputeNotifier = new DisputeNotifier(notifier, config as unknown as ConfigService<EnvironmentVariables, true>);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('when raised', () => {
    it('sends the bidder and the athlete message', async () => {
      await disputeNotifier.raised(input);

      expect(notifier.send.mock.calls.map(([message]) => message.kind)).toEqual([
        'dispute_raised_bidder',
        'dispute_raised_athlete',
      ]);
    });
  });

  describe('when resolved by refund', () => {
    it('sends both parties the refund copy', async () => {
      await disputeNotifier.resolved(input, 'REFUND');

      expect(notifier.send.mock.calls.map(([message]) => message.kind)).toEqual([
        'dispute_resolved_bidder',
        'dispute_resolved_athlete',
      ]);
      expect(notifier.send.mock.calls[0][0].text).toContain('refunded');
    });
  });

  describe('when upheld', () => {
    it('sends both parties the upheld copy', async () => {
      await disputeNotifier.resolved(input, 'UPHELD');

      expect(notifier.send).toHaveBeenCalledTimes(2);
      expect(notifier.send.mock.calls[0][0].text).toContain('not upheld');
    });
  });

  describe('when the first send throws', () => {
    it('still sends the second and warns without the email', async () => {
      notifier.send.mockRejectedValueOnce(new Error('boom bidder@example.com'));

      await expect(disputeNotifier.raised(input)).resolves.toBeUndefined();

      expect(notifier.send).toHaveBeenCalledTimes(2);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).not.toContain('@');
    });
  });
});

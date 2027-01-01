import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { auctionId, bidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { Notifier } from '../../../notifications/notifier';
import { OutbidNotifier } from './outbid-notifier';
import type { OutbidContact } from './place-bid.usecase.db';

function input(contact: Partial<OutbidContact> = {}): Parameters<OutbidNotifier['notify']>[0] {
  return {
    auctionId: auctionId('auction-1'),
    outbidBidId: bidId('bid-1'),
    contact: { email: ' Prev@Example.com ', raceName: 'Hyrox London', zone: 'LEFT_PEC', ...contact },
    newLeadingCents: cents(5500),
  };
}

describe('OutbidNotifier', () => {
  let notifier: DeepMockProxy<Notifier>;
  let outbidNotifier: OutbidNotifier;
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    notifier = mockDeep<Notifier>();
    const config = { get: vi.fn().mockReturnValue('https://app.example.com') };
    outbidNotifier = new OutbidNotifier(notifier, config as unknown as ConfigService<EnvironmentVariables, true>);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('when the previous leader can be emailed', () => {
    it('sends the outbid message to the normalized address', async () => {
      await outbidNotifier.notify(input());

      expect(notifier.send).toHaveBeenCalledTimes(1);
      expect(notifier.send).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'bid_outbid_bidder', to: 'prev@example.com' }),
      );
    });
  });

  describe('when the stored email is invalid', () => {
    it('sends nothing, resolves, and logs without the address', async () => {
      await expect(outbidNotifier.notify(input({ email: 'not-an-email' }))).resolves.toBeUndefined();

      expect(notifier.send).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledWith(expect.not.stringContaining('not-an-email'));
    });
  });

  describe('when sending throws', () => {
    beforeEach(() => {
      notifier.send.mockRejectedValue(new Error('prev@example.com rejected'));
    });

    it('resolves and logs only the error class', async () => {
      await expect(outbidNotifier.notify(input())).resolves.toBeUndefined();

      expect(warn).toHaveBeenCalledWith('Bid bid-1 outbid notification skipped: Error');
    });
  });
});

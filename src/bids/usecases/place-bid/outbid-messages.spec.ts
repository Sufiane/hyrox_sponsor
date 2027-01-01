import { normalizeEmail } from '../../../common/email';
import { auctionId, bidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { outbidMessage, type OutbidContext } from './outbid-messages';

function context(overrides: Partial<OutbidContext> = {}): OutbidContext {
  return {
    auctionId: auctionId('auction-1'),
    outbidBidId: bidId('bid-1'),
    zone: 'LEFT_PEC',
    raceName: 'Hyrox London',
    bidderEmail: normalizeEmail('bidder@example.com'),
    newLeadingCents: cents(5500),
    webBaseUrl: 'https://app.example.com',
    ...overrides,
  };
}

describe('outbidMessage', () => {
  describe('when composing the message', () => {
    it('targets the previous leader with an outbid key', () => {
      const message = outbidMessage(context());

      expect([message.kind, message.to, message.idempotencyKey]).toEqual([
        'bid_outbid_bidder',
        'bidder@example.com',
        'bid-1:bid_outbid_bidder',
      ]);
    });

    it('names the zone and race in the subject', () => {
      expect(outbidMessage(context()).subject).toBe('You have been outbid: left pec at Hyrox London');
    });

    it('links the auction and shows the new amount in the text', () => {
      const { text } = outbidMessage(context());

      expect(text).toContain('https://app.example.com/auctions/auction-1');
      expect(text).toContain('$55.00');
    });

    it('links the notification preferences in the html', () => {
      expect(outbidMessage(context()).html).toContain('https://app.example.com/bidder/notifications');
    });
  });
});

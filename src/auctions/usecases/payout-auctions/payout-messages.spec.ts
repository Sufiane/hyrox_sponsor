import { normalizeEmail } from '../../../common/email';
import { auctionId as toAuctionId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { payoutSentMessage, type PayoutMessageContext } from './payout-messages';

const context: PayoutMessageContext = {
  auctionId: toAuctionId('auction-1'),
  zone: 'LEFT_PEC',
  raceName: 'Hyrox London',
  athleteName: 'Alex Runner',
  athleteEmail: normalizeEmail('alex@example.com'),
  grossAmountCents: cents(10_000),
  commissionCents: cents(1_500),
  payoutCents: cents(8_500),
};

describe('payoutSentMessage', () => {
  const message = payoutSentMessage(context);

  it('targets the athlete with the payout kind', () => {
    expect(message.to).toBe('alex@example.com');
    expect(message.kind).toBe('payout_sent_athlete');
  });

  it('keys the message by auction and kind', () => {
    expect(message.idempotencyKey).toBe('auction-1:payout_sent_athlete');
  });

  it('shows gross, commission, net, zone, race and the reference', () => {
    expect(message.text).toContain('$100.00');
    expect(message.text).toContain('$15.00');
    expect(message.text).toContain('$85.00');
    expect(message.text).toContain('left pec');
    expect(message.text).toContain('Hyrox London');
    expect(message.text).toContain('Reference: auction-1');
  });

  it('subjects name the zone and the race', () => {
    expect(message.subject).toContain('left pec');
    expect(message.subject).toContain('Hyrox London');
  });

  describe('when the zone is ASS', () => {
    it('labels it glutes', () => {
      const labelled = payoutSentMessage({ ...context, zone: 'ASS' });

      expect(labelled.text).toContain('glutes');
    });
  });

  describe('when the zone has no label', () => {
    it('humanizes the enum name', () => {
      const labelled = payoutSentMessage({ ...context, zone: 'SOME_NEW_ZONE' });

      expect(labelled.text).toContain('some new zone');
    });
  });
});

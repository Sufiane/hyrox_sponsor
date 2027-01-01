import { normalizeEmail } from '../common/email';
import { auctionId, disputeId } from '../common/ids';
import { cents } from '../common/money';
import { disputeRaisedMessages, disputeResolvedMessages, type DisputeResolvedContext } from './dispute-messages';

function context(overrides: Partial<DisputeResolvedContext> = {}): DisputeResolvedContext {
  return {
    disputeId: disputeId('dispute-1'),
    auctionId: auctionId('auction-1'),
    zone: 'LEFT_PEC',
    raceName: 'Hyrox London',
    bidderEmail: normalizeEmail('bidder@example.com'),
    athleteEmail: normalizeEmail('alex@example.com'),
    athleteName: 'Alex Runner',
    webBaseUrl: 'https://app.example.com',
    amountCents: cents(15_000),
    resolutionNotes: null,
    ...overrides,
  };
}

describe('disputeRaisedMessages', () => {
  describe('when both parties have an email', () => {
    it('returns bidder then athlete with dispute keys', () => {
      const messages = disputeRaisedMessages(context());

      expect(messages.map((message) => [message.kind, message.to, message.idempotencyKey])).toEqual([
        ['dispute_raised_bidder', 'bidder@example.com', 'dispute-1:dispute_raised_bidder'],
        ['dispute_raised_athlete', 'alex@example.com', 'dispute-1:dispute_raised_athlete'],
      ]);
    });

    it('links each party to their own page with plain urls', () => {
      const [bidder, athlete] = disputeRaisedMessages(context());

      expect(bidder.text).toContain('https://app.example.com/bidder/bids');
      expect(athlete.text).toContain('https://app.example.com/account/proofs');
    });
  });

  describe('when the bidder email is missing', () => {
    it('returns only the athlete message', () => {
      expect(disputeRaisedMessages(context({ bidderEmail: null })).map((message) => message.kind)).toEqual([
        'dispute_raised_athlete',
      ]);
    });
  });
});

describe('disputeResolvedMessages', () => {
  describe('when the decision is a refund', () => {
    it('mentions the refund amount to the bidder', () => {
      const [bidder, athlete] = disputeResolvedMessages(context(), 'REFUND');

      expect(bidder.kind).toBe('dispute_resolved_bidder');
      expect(bidder.text).toContain('$150.00 is being refunded');
      expect(athlete.kind).toBe('dispute_resolved_athlete');
      expect(athlete.text).toContain('sponsor was refunded');
    });

    it('omits the amount sentence when the amount is unknown', () => {
      const [bidder] = disputeResolvedMessages(context({ amountCents: null }), 'REFUND');

      expect(bidder.text).not.toContain('being refunded');
    });
  });

  describe('when the decision is upheld', () => {
    it('includes the notes for the bidder only when present', () => {
      const [bidder, athlete] = disputeResolvedMessages(context({ resolutionNotes: 'proof was valid' }), 'UPHELD');

      expect(bidder.text).toContain('Notes: proof was valid');
      expect(bidder.text).toContain('No refund will be issued');
      expect(athlete.text).not.toContain('proof was valid');
    });

    it('omits the notes sentence when null', () => {
      const [bidder] = disputeResolvedMessages(context(), 'UPHELD');

      expect(bidder.text).not.toContain('Notes:');
    });
  });

  describe('when the bidder email is missing', () => {
    it('returns only the athlete message', () => {
      expect(disputeResolvedMessages(context({ bidderEmail: null }), 'UPHELD')).toHaveLength(1);
    });
  });
});

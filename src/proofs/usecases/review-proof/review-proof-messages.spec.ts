import { normalizeEmail } from '../../../common/email';
import { auctionId } from '../../../common/ids';
import { ianaTimezone } from '../../../common/iana-timezone';
import { proofApprovedMessages, proofRejectedMessage, type ReviewProofMessageContext } from './review-proof-messages';

function context(overrides: Partial<ReviewProofMessageContext> = {}): ReviewProofMessageContext {
  return {
    auctionId: auctionId('auction-1'),
    zone: 'LEFT_PEC',
    raceName: 'Hyrox London',
    athleteName: 'Alex Runner',
    athleteEmail: normalizeEmail('alex@example.com'),
    bidderEmail: normalizeEmail('bidder@example.com'),
    webBaseUrl: 'https://app.example.com',
    proofDeadlineAt: new Date('2026-11-09T18:00:00Z'),
    raceTimezone: ianaTimezone('Europe/London'),
    ...overrides,
  };
}

describe('proofApprovedMessages', () => {
  describe('when the auction has a bidder', () => {
    it('returns the athlete then the bidder message', () => {
      const messages = proofApprovedMessages(context());

      expect(messages.map((message) => [message.kind, message.to, message.idempotencyKey])).toEqual([
        ['proof_approved_athlete', 'alex@example.com', 'auction-1:proof_approved_athlete'],
        ['proof_approved_bidder', 'bidder@example.com', 'auction-1:proof_approved_bidder'],
      ]);
    });

    it('links each recipient to their own page', () => {
      const [athlete, bidder] = proofApprovedMessages(context());

      expect(athlete.text).toContain('https://app.example.com/account/proofs');
      expect(bidder.text).toContain('https://app.example.com/bidder/bids');
      expect(bidder.text).toContain('Alex Runner carried your logo');
    });
  });

  describe('when the bidder email is missing', () => {
    it('returns only the athlete message', () => {
      const messages = proofApprovedMessages(context({ bidderEmail: null }));

      expect(messages.map((message) => message.kind)).toEqual(['proof_approved_athlete']);
    });
  });
});

describe('proofRejectedMessage', () => {
  const reviewedAt = new Date('2026-11-08T10:00:00Z');

  describe('when a reason is given', () => {
    it('addresses the athlete with a time-scoped key', () => {
      const message = proofRejectedMessage(context({ reason: 'blurry' }), reviewedAt);

      expect(message.kind).toBe('proof_rejected_athlete');
      expect(message.to).toBe('alex@example.com');
      expect(message.idempotencyKey).toBe(`auction-1:${reviewedAt.getTime()}:proof_rejected_athlete`);
    });

    it('includes the reason and the new deadline', () => {
      const message = proofRejectedMessage(context({ reason: 'blurry' }), reviewedAt);

      expect(message.text).toContain('Reason: blurry');
      expect(message.text).toContain('Submit a new proof before November 9, 2026');
      expect(message.text).toContain('https://app.example.com/account/proofs');
    });

    it('escapes the reason in html', () => {
      const message = proofRejectedMessage(context({ reason: '<script>x</script>' }), reviewedAt);

      expect(message.html).toContain('&lt;script&gt;x&lt;/script&gt;');
      expect(message.html).not.toContain('<script>');
    });
  });

  describe('when there is no reason and no deadline', () => {
    it('omits both sentences', () => {
      const message = proofRejectedMessage(context({ proofDeadlineAt: null }), reviewedAt);

      expect(message.text).not.toContain('Reason:');
      expect(message.text).not.toContain('Submit a new proof before');
    });
  });
});

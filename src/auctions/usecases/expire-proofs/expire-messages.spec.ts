import { normalizeEmail } from '../../../common/email';
import { auctionId as toAuctionId } from '../../../common/ids';
import { cents } from '../../../common/money';
import {
  proofDeadlineReminderMessage,
  proofExpiredRefundAthleteMessage,
  proofExpiredRefundBidderMessage,
  type ProofDeadlineReminderContext,
} from './expire-messages';

const WEB_BASE_URL = 'http://localhost:5173';
const reminderContext: ProofDeadlineReminderContext = {
  auctionId: toAuctionId('auction-1'),
  zone: 'LEFT_PEC',
  raceName: 'Hyrox London',
  athleteName: 'Alex Runner',
  athleteEmail: normalizeEmail('alex@example.com'),
  proofDeadlineAt: new Date('2026-11-09T18:00:00Z'),
  webBaseUrl: WEB_BASE_URL,
};

describe('proofDeadlineReminderMessage', () => {
  const message = proofDeadlineReminderMessage(reminderContext);

  it('targets the athlete with the reminder kind', () => {
    expect(message.to).toBe('alex@example.com');
    expect(message.kind).toBe('proof_deadline_reminder_athlete');
  });

  it('keys the message by auction and kind', () => {
    expect(message.idempotencyKey).toBe('auction-1:proof_deadline_reminder_athlete');
  });

  it('subjects name the zone and the race', () => {
    expect(message.subject).toContain('left pec');
    expect(message.subject).toContain('Hyrox London');
  });

  it('links to the proofs page and names the expiry consequence', () => {
    expect(message.text).toContain('http://localhost:5173/account/proofs');
    expect(message.text).toContain('refunded');
    expect(message.text).toContain('Reference: auction-1');
  });
});

describe('proofExpiredRefundBidderMessage', () => {
  const message = proofExpiredRefundBidderMessage({
    auctionId: toAuctionId('auction-1'),
    zone: 'LEFT_PEC',
    raceName: 'Hyrox London',
    bidderEmail: normalizeEmail('bidder@example.com'),
    refundCents: cents(941),
    feeCents: cents(59),
  });

  it('targets the bidder with the refund kind', () => {
    expect(message.to).toBe('bidder@example.com');
    expect(message.kind).toBe('proof_expired_refund_bidder');
  });

  it('keys the message by auction and kind', () => {
    expect(message.idempotencyKey).toBe('auction-1:proof_expired_refund_bidder');
  });

  it('shows the refund and the retained fee with zone, race and reference', () => {
    expect(message.text).toContain('$9.41');
    expect(message.text).toContain('$0.59');
    expect(message.text).toContain('left pec');
    expect(message.text).toContain('Hyrox London');
    expect(message.text).toContain('Reference: auction-1');
    expect(message.subject).toBe('Your sponsorship payment was refunded');
  });
});

describe('proofExpiredRefundAthleteMessage', () => {
  const message = proofExpiredRefundAthleteMessage({
    auctionId: toAuctionId('auction-1'),
    zone: 'LEFT_PEC',
    raceName: 'Hyrox London',
    athleteEmail: normalizeEmail('alex@example.com'),
    refundCents: cents(941),
    feeCents: cents(59),
    proofDeadlineAt: new Date('2026-11-09T18:00:00Z'),
  });

  it('targets the athlete with the refund kind', () => {
    expect(message.to).toBe('alex@example.com');
    expect(message.kind).toBe('proof_expired_refund_athlete');
  });

  it('keys the message by auction and kind', () => {
    expect(message.idempotencyKey).toBe('auction-1:proof_expired_refund_athlete');
  });

  it('shows the refund, the fee, the strike and the deadline', () => {
    expect(message.text).toContain('$9.41');
    expect(message.text).toContain('$0.59');
    expect(message.text).toContain('strike');
    expect(message.text).toContain('2026-11-09T18:00:00.000Z');
    expect(message.text).toContain('left pec');
    expect(message.text).toContain('Hyrox London');
    expect(message.text).toContain('Reference: auction-1');
    expect(message.subject).toBe('Sponsorship refunded: proof not received');
  });
});

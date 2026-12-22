import { normalizeEmail } from '../../../common/email';
import { raceEntryId } from '../../../common/ids';
import { payoutSetupNudgeMessage } from './pre-open-payouts-messages';

const context = {
  raceEntryId: raceEntryId('entry-1'),
  raceName: 'Hyrox London',
  athleteName: 'Alex Runner',
  athleteEmail: normalizeEmail('alex@example.com'),
  webBaseUrl: 'http://localhost:5173',
  daysUntilOpen: 3,
};

describe('payoutSetupNudgeMessage', () => {
  it('uses the nudge kind and recipient', () => {
    const message = payoutSetupNudgeMessage(context);

    expect(message.kind).toBe('payout_setup_nudge');
    expect(message.to).toBe('alex@example.com');
  });

  it('names the race in the subject', () => {
    expect(payoutSetupNudgeMessage(context).subject).toBe('Set up payouts before your Hyrox London auctions open');
  });

  it('links to the payouts page and carries the reference', () => {
    const { text } = payoutSetupNudgeMessage(context);

    expect(text).toContain('http://localhost:5173/account/payouts');
    expect(text).toContain('Reference: entry-1');
  });

  it('keys idempotency on the race entry', () => {
    expect(payoutSetupNudgeMessage(context).idempotencyKey).toBe('entry-1:payout_setup_nudge');
  });

  describe('when several days remain', () => {
    it('says about that many days', () => {
      expect(payoutSetupNudgeMessage(context).text).toContain('open in about 3 days');
    });
  });

  describe('when one day remains', () => {
    it('says about 1 day', () => {
      expect(payoutSetupNudgeMessage({ ...context, daysUntilOpen: 1 }).text).toContain('open in about 1 day.');
    });
  });

  it('carries no refund or deadline wording', () => {
    expect(payoutSetupNudgeMessage(context).text).not.toMatch(/refund|deadline|forfeit/i);
  });
});

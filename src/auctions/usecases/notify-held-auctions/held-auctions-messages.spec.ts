import { normalizeEmail } from '../../../common/email';
import { raceEntryId } from '../../../common/ids';
import { auctionsHeldForPayoutsMessage } from './held-auctions-messages';

const context = {
  raceEntryId: raceEntryId('entry-1'),
  raceName: 'Hyrox London',
  athleteName: 'Alex Runner',
  athleteEmail: normalizeEmail('alex@example.com'),
  webBaseUrl: 'http://localhost:5173',
};

describe('auctionsHeldForPayoutsMessage', () => {
  it('uses the hold notification kind and recipient', () => {
    const message = auctionsHeldForPayoutsMessage(context);

    expect(message.kind).toBe('auction_waiting_for_payouts');
    expect(message.to).toBe('alex@example.com');
  });

  it('names the race in the subject', () => {
    expect(auctionsHeldForPayoutsMessage(context).subject).toBe(
      'Set up payouts so your Hyrox London auctions can open',
    );
  });

  it('links to the payouts page and carries the reference', () => {
    const { text } = auctionsHeldForPayoutsMessage(context);

    expect(text).toContain('http://localhost:5173/account/payouts');
    expect(text).toContain('Reference: entry-1');
  });

  it('keys idempotency on the race entry', () => {
    expect(auctionsHeldForPayoutsMessage(context).idempotencyKey).toBe('entry-1:auction_waiting_for_payouts');
  });
});

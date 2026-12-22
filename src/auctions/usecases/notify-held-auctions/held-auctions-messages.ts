import type { NormalizedEmail } from '../../../common/email';
import type { RaceEntryId } from '../../../common/ids';
import type { OutboundMessage } from '../../../notifications/notifier';

export type HeldAuctionsContext = {
  raceEntryId: RaceEntryId;
  raceName: string;
  athleteName: string;
  athleteEmail: NormalizedEmail;
  webBaseUrl: string;
};

export function auctionsHeldForPayoutsMessage(context: HeldAuctionsContext): OutboundMessage {
  const paragraphs = [
    `Hi ${context.athleteName}, your entry for ${context.raceName} is verified, but your auctions have not opened because payouts are not set up yet.`,
    'Finish your payout setup and your auctions open automatically, as long as the auction window has not ended.',
    `Set up payouts here: ${context.webBaseUrl}/account/payouts`,
  ];

  return {
    kind: 'auction_waiting_for_payouts',
    to: context.athleteEmail,
    subject: `Set up payouts so your ${context.raceName} auctions can open`,
    text: [...paragraphs, `Reference: ${context.raceEntryId}`].join('\n\n'),
    idempotencyKey: `${context.raceEntryId}:auction_waiting_for_payouts`,
  };
}

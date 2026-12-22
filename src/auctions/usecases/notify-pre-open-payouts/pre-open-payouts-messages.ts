import type { NormalizedEmail } from '../../../common/email';
import type { RaceEntryId } from '../../../common/ids';
import type { OutboundMessage } from '../../../notifications/notifier';

export type PreOpenPayoutsContext = {
  raceEntryId: RaceEntryId;
  raceName: string;
  athleteName: string;
  athleteEmail: NormalizedEmail;
  webBaseUrl: string;
  daysUntilOpen: number;
};

export function payoutSetupNudgeMessage(context: PreOpenPayoutsContext): OutboundMessage {
  const dayLabel = context.daysUntilOpen === 1 ? 'day' : 'days';
  const paragraphs = [
    `Hi ${context.athleteName}, your auctions for ${context.raceName} open in about ${context.daysUntilOpen} ${dayLabel}.`,
    'Auctions only open once payouts are set up, so finish your payout setup now to start on time.',
    `Set up payouts here: ${context.webBaseUrl}/account/payouts`,
    'If you have already finished, ignore this.',
  ];

  return {
    kind: 'payout_setup_nudge',
    to: context.athleteEmail,
    subject: `Set up payouts before your ${context.raceName} auctions open`,
    text: [...paragraphs, `Reference: ${context.raceEntryId}`].join('\n\n'),
    idempotencyKey: `${context.raceEntryId}:payout_setup_nudge`,
  };
}

import type { NormalizedEmail } from '../../../common/email';
import type { RaceEntryId } from '../../../common/ids';
import type { OutboundMessage } from '../../../notifications/notifier';

const LAST_SLOT = 3;

export type BlockedPayoutsContext = {
  raceEntryId: RaceEntryId;
  raceName: string;
  athleteName: string;
  athleteEmail: NormalizedEmail;
  webBaseUrl: string;
  waitingCount: number;
  daysWaiting: number;
  slot: number;
};

export function payoutSetupReminderMessage(context: BlockedPayoutsContext): OutboundMessage {
  const waiting =
    context.waitingCount === 1
      ? `1 approved sponsorship for ${context.raceName} is waiting for payout`
      : `${context.waitingCount} approved sponsorships for ${context.raceName} are waiting for payout`;
  const paragraphs = [
    `Hi ${context.athleteName}, ${waiting}, approved ${context.daysWaiting} days ago, because your payouts are not set up yet.`,
    `Set up or fix payouts here: ${context.webBaseUrl}/account/payouts`,
    'If you have already done this, you can ignore this email.',
  ];

  if (context.slot === LAST_SLOT) {
    paragraphs.push('This is the last automatic reminder.');
  }

  return {
    kind: 'payout_setup_reminder',
    to: context.athleteEmail,
    subject: `Set up payouts to receive your sponsorship payout for ${context.raceName}`,
    text: [...paragraphs, `Reference: ${context.raceEntryId}`].join('\n\n'),
    idempotencyKey: `${context.raceEntryId}:payout_setup_reminder:${context.slot}`,
  };
}

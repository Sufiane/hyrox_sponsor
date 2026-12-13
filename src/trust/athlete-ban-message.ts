import type { NormalizedEmail } from '../common/email';
import type { AthleteId } from '../common/ids';
import type { OutboundMessage } from '../notifications/notifier';

export type AthleteBanContext = {
  athleteId: AthleteId;
  athleteName: string;
  athleteEmail: NormalizedEmail;
  activeCount: number;
  bannedAt: Date;
};

export function athleteBanMessage(context: AthleteBanContext): OutboundMessage {
  const paragraphs = [
    `Hi ${context.athleteName},`,
    `Your athlete account has been suspended because it reached ${context.activeCount} strikes.`,
    `You can no longer sign in or submit proofs. If you believe this is a mistake, contact support to appeal.`,
  ];

  return {
    kind: 'athlete_banned',
    to: context.athleteEmail,
    subject: 'Your athlete account has been suspended',
    text: paragraphs.join('\n\n'),
    idempotencyKey: `${context.athleteId}:athlete_banned:${context.bannedAt.getTime()}`,
  };
}

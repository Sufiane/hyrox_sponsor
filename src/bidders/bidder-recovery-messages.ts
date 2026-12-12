import type { NormalizedEmail } from '../common/email';
import type { OutboundMessage } from '../notifications/notifier';

export type BidderRecoveryMessageInput = {
  to: NormalizedEmail;
  recoveryUrl: string;
  tokenId: string;
  ttlMinutes: number;
};

export function bidderRecoveryMessage(input: BidderRecoveryMessageInput): OutboundMessage {
  return {
    kind: 'bidder_recovery_link',
    to: input.to,
    subject: 'Your HYROX bidding sign-in link',
    text: [
      'Use this link to sign in to bidding on this device:',
      input.recoveryUrl,
      '',
      `The link works once and expires in ${input.ttlMinutes} minutes.`,
      'If you did not ask for it, you can ignore this email.',
    ].join('\n'),
    idempotencyKey: `bidder-recovery:${input.tokenId}`,
  };
}

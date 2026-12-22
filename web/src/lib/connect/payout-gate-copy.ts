import type { ConnectStatus } from './connect-api.ts';

export type PayoutGateContext = 'entries' | 'proofs' | 'home';

const MESSAGES: Record<Exclude<ConnectStatus, 'READY'>, string> = {
  NOT_STARTED: 'Set up payouts to get paid. Your auctions will not open until payouts are set up.',
  INCOMPLETE: 'Finish payout setup. Your auctions will not open until it is complete.',
  RESTRICTED: 'Payouts need attention. Fix your payout details so your auctions can open and you can be paid.',
};

const PROOFS_SENTENCE = 'You cannot be paid for an approved proof until payouts are set up.';

export function payoutGateMessage(status: ConnectStatus, context: PayoutGateContext): string | null {
  if (status === 'READY') {
    return null;
  }

  if (context === 'proofs') {
    return `${MESSAGES[status]} ${PROOFS_SENTENCE}`;
  }

  return MESSAGES[status];
}

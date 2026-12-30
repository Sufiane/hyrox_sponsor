import type { BidderDisputeState, BidderProofState, BidderStanding } from '@hyrox-sponsor/shared/bidder-portal';
import {
  BADGE_BASE_CLASS,
  BADGE_DANGER_CLASS,
  BADGE_NEUTRAL_CLASS,
  BADGE_SUCCESS_CLASS,
  BADGE_WARN_CLASS,
} from '../ui/ui-classes.ts';

export interface StateCopy {
  label: string;
  badgeClass: string;
  hint: string;
}

const SUCCESS = `${BADGE_BASE_CLASS} ${BADGE_SUCCESS_CLASS}`;
const WARN = `${BADGE_BASE_CLASS} ${BADGE_WARN_CLASS}`;
const DANGER = `${BADGE_BASE_CLASS} ${BADGE_DANGER_CLASS}`;
const NEUTRAL = `${BADGE_BASE_CLASS} ${BADGE_NEUTRAL_CLASS}`;

const STANDINGS: Record<BidderStanding, StateCopy> = {
  leading: { label: 'Leading', badgeClass: SUCCESS, hint: 'You hold the highest bid while the auction runs.' },
  pending_result: {
    label: 'Confirming result',
    badgeClass: WARN,
    hint: 'Bidding has closed. We are confirming the winner and payment.',
  },
  outbid: { label: 'Outbid', badgeClass: WARN, hint: 'Another bidder is ahead of you.' },
  won: { label: 'Won', badgeClass: SUCCESS, hint: 'You won this zone. The athlete now submits proof.' },
  lost: { label: 'Lost', badgeClass: NEUTRAL, hint: 'The auction closed and another bidder won.' },
  refunded: { label: 'Refunded', badgeClass: NEUTRAL, hint: 'Your payment for this zone was refunded.' },
  payment_failed: {
    label: 'Payment failed',
    badgeClass: DANGER,
    hint: 'We could not collect payment for this bid.',
  },
};

const PROOFS: Record<BidderProofState, StateCopy> = {
  none: { label: 'Waiting for proof', badgeClass: NEUTRAL, hint: 'The athlete has not submitted proof yet.' },
  pending: { label: 'Proof under review', badgeClass: WARN, hint: 'Proof received. Our team is reviewing it.' },
  approved: { label: 'Proof approved', badgeClass: SUCCESS, hint: 'Our team approved the proof.' },
  rejected: {
    label: 'Proof being redone',
    badgeClass: WARN,
    hint: 'The proof was not accepted. The athlete is resubmitting.',
  },
};

const DISPUTES: Record<BidderDisputeState, StateCopy> = {
  disputed: { label: 'Disputed', badgeClass: WARN, hint: 'Your dispute is open and payout is paused.' },
  under_arbitration: {
    label: 'Under arbitration',
    badgeClass: WARN,
    hint: 'Staff are reviewing both sides of your dispute.',
  },
  resolved_refunded: {
    label: 'Resolved: refunded',
    badgeClass: SUCCESS,
    hint: 'Staff upheld your dispute and refunded you.',
  },
  resolved_upheld: {
    label: 'Resolved: sale upheld',
    badgeClass: NEUTRAL,
    hint: 'Staff reviewed your dispute and kept the sale in place.',
  },
};

export function standingCopy(standing: BidderStanding): StateCopy {
  return STANDINGS[standing];
}

export function proofCopy(state: BidderProofState): StateCopy {
  return PROOFS[state];
}

export function disputeCopy(state: BidderDisputeState): StateCopy {
  return DISPUTES[state];
}

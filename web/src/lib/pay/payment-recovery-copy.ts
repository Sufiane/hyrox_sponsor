export type NoticePhase =
  'loading' | 'submitted' | 'closed' | 'expired' | 'invalid' | 'busy' | 'throttled' | 'retry' | 'unconfigured';

export type FailedKind = 'declined' | 'authentication_failed' | 'unavailable';

export interface PhaseCopy {
  heading: string;
  body: string;
}

export const NOTICE_COPY: Readonly<Record<NoticePhase, PhaseCopy>> = {
  loading: { heading: 'Opening your payment', body: 'One moment while we check your link.' },
  submitted: {
    heading: 'Payment submitted',
    body: 'We are confirming it with your bank. A confirmation email follows within a few minutes. You can close this page.',
  },
  closed: {
    heading: 'This payment link is closed',
    body: 'It may already be paid, have expired, or no longer be needed. If you already paid, a confirmation email is on its way. Nothing else to do.',
  },
  expired: {
    heading: 'Time to confirm has passed',
    body: 'The window has closed. The sale moves to the next bidder and you will not be charged.',
  },
  invalid: {
    heading: 'This link does not work',
    body: 'Open the link from your latest email again. If it still fails, the link may have expired.',
  },
  busy: {
    heading: 'Payment in progress',
    body: 'Your bank is still processing a payment for this sale. Check back in a few minutes. You will get an email either way.',
  },
  throttled: { heading: 'Too many attempts', body: 'Wait a minute, then try again.' },
  retry: { heading: 'We could not load this page', body: 'Check your connection and try again.' },
  unconfigured: {
    heading: 'Card payments are not available',
    body: 'Payment confirmation is not set up here. Try again later.',
  },
};

export const FAILED_COPY: Readonly<Record<FailedKind, string>> = {
  declined: 'Your bank declined this payment.',
  authentication_failed: 'Your bank could not verify this payment.',
  unavailable: 'We could not reach our payment provider.',
};

export const FAILED_GUIDANCE =
  'If it keeps failing, contact your bank to approve the payment. If the window closes, the sale moves to the next bidder and you will not be charged.';

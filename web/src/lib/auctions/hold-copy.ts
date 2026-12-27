import { formatCents } from './format-cents.ts';

export interface HoldDisclosure {
  heading: string;
  lines: string[];
}

export const FALLBACK_CONSENT_LABEL =
  "If the winning bid can't be paid, I agree the spot may go to the next highest bidder, and my card is charged my own bid.";

export function holdDisclosure(amountCents: number): HoldDisclosure {
  const amount = formatCents(amountCents);

  return {
    heading: 'This places a hold, not a charge',
    lines: [
      `We will ask your card to reserve ${amount}. Nothing is taken from your account now.`,
      'If someone outbids you, the hold is released automatically. Your bank can take a few business days to show the funds as available again.',
      `If you are still the high bidder when the auction closes, the hold is captured and your card is charged ${amount}. Holds can expire after about 7 days; if yours has, your saved card is charged instead.`,
      "Payment is kept in escrow until the athlete's proof is accepted.",
    ],
  };
}

export function outbidNotice(ownAmountCents: number): string {
  return `You were outbid. Your hold of ${formatCents(ownAmountCents)} is being released.`;
}

export function leadingNotice(amountCents: number): string {
  return `You are the high bidder at ${formatCents(amountCents)}. Your card has a hold, not a charge.`;
}

// Complement of PAYOUT_READY_ATHLETE; must stay equivalent to connectStatus(...) !== 'READY'; proven by notify-blocked-payouts.usecase.db.int.spec.ts.
export const NOT_PAYOUT_READY_ATHLETE = [
  { stripeConnectAccountId: null },
  { stripeConnectDetailsSubmitted: false },
  { stripeConnectPayoutsEnabled: false },
] as const;

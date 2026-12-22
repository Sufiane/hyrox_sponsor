// Must stay equivalent to connectStatus(...) === 'READY'; proven by open-auctions.usecase.db.int.spec.ts.
export const PAYOUT_READY_ATHLETE = {
  isBanned: false,
  stripeConnectAccountId: { not: null },
  stripeConnectDetailsSubmitted: true,
  stripeConnectPayoutsEnabled: true,
} as const;

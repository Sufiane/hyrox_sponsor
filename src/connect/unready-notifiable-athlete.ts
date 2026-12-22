import { NOT_PAYOUT_READY_ATHLETE } from './not-payout-ready-athlete';

export const UNREADY_NOTIFIABLE_ATHLETE = {
  isBanned: false,
  emailVerifiedAt: { not: null },
  OR: [...NOT_PAYOUT_READY_ATHLETE],
};

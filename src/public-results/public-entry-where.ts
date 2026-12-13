import type { Prisma } from '@prisma/client';

export type PublicResultStatus = 'PENDING' | 'VERIFIED';

export const PUBLIC_RESULT_STATUSES: readonly PublicResultStatus[] = ['PENDING', 'VERIFIED'];

export const PUBLIC_ENTRY_BASE = {
  verificationStatus: 'VERIFIED',
  athlete: { isBanned: false },
} as const satisfies Prisma.RaceEntryWhereInput;

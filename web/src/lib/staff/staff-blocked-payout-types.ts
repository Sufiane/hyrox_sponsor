import type { ConnectStatus } from '../connect/connect-api.ts';

export interface StaffBlockedPayoutItem {
  raceEntryId: string;
  raceName: string;
  athlete: { id: string; name: string; email: string };
  connectStatus: ConnectStatus;
  emailVerified: boolean;
  isBanned: boolean;
  waitingCount: number;
  oldestApprovedAt: string;
  daysWaiting: number;
  remindersSent: number;
  remindersExhausted: boolean;
  lastStaffNudgeAt: string | null;
  lastStaffNudgeBy: string | null;
  canNudge: boolean;
  amountAtRiskCents?: number;
}

export interface BlockedPayoutListResult {
  items: StaffBlockedPayoutItem[];
  total: number;
}

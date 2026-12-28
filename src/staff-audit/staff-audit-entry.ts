import type { StaffId } from '../common/ids';

export type StaffAuditDetail = Record<string, string>;

export type StaffAuditEntry = {
  staffId: StaffId;
  action: string;
  targetType: string;
  targetId: string;
  detail: StaffAuditDetail | null;
};

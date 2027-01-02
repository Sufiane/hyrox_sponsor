import { SetMetadata, type CustomDecorator } from '@nestjs/common';

export const STAFF_AUDITED_KEY = 'staff_audited';

type StaffAuditedTarget =
  { targetParam: string; targetResponseField?: never } | { targetResponseField: string; targetParam?: never };

export type StaffAuditedOptions = StaffAuditedTarget & {
  action: string;
  targetType: string;
  bodyFields?: readonly string[];
};

export function StaffAudited(options: StaffAuditedOptions): CustomDecorator {
  return SetMetadata(STAFF_AUDITED_KEY, options);
}

import { SetMetadata, type CustomDecorator } from '@nestjs/common';

export const STAFF_AUDITED_KEY = 'staff_audited';

export type StaffAuditedOptions = {
  action: string;
  targetType: string;
  targetParam: string;
  bodyFields?: readonly string[];
};

export function StaffAudited(options: StaffAuditedOptions): CustomDecorator {
  return SetMetadata(STAFF_AUDITED_KEY, options);
}

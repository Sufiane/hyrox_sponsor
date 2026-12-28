import { Injectable, Logger } from '@nestjs/common';
import type { StaffAuditEntry } from './staff-audit-entry';
import { StaffAuditDb } from './staff-audit.db';

@Injectable()
export class StaffAuditService {
  private readonly logger = new Logger(StaffAuditService.name);

  constructor(private readonly db: StaffAuditDb) {}

  async record(entry: StaffAuditEntry): Promise<void> {
    try {
      await this.db.insert(entry);
    } catch (error) {
      const stack = error instanceof Error ? (error.stack ?? error.message) : String(error);

      this.logger.error(
        `staff_audit_write_failed staff=${entry.staffId} action=${entry.action} target=${entry.targetType}:${entry.targetId} detail=${JSON.stringify(entry.detail)}`,
        stack,
      );
    }
  }
}

import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { StaffAuditEntry } from './staff-audit-entry';

@Injectable()
export class StaffAuditDb {
  constructor(private readonly prisma: PrismaService) {}

  async insert(entry: StaffAuditEntry): Promise<void> {
    await this.prisma.staffActionLog.create({
      data: {
        staffId: entry.staffId,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        detail: entry.detail ?? Prisma.DbNull,
      },
    });
  }
}

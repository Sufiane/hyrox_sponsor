import { Prisma } from '@prisma/client';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { StaffId } from '../common/ids';
import type { PrismaService } from '../prisma/prisma.service';
import type { StaffAuditEntry } from './staff-audit-entry';
import { StaffAuditDb } from './staff-audit.db';

describe('StaffAuditDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: StaffAuditDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new StaffAuditDb(prisma);
  });

  describe('insert', () => {
    describe('when the entry has detail', () => {
      it('creates the row with the detail', async () => {
        const entry: StaffAuditEntry = {
          staffId: 'staff-1' as StaffId,
          action: 'bib.reject',
          targetType: 'race_entry',
          targetId: 'entry-1',
          detail: { reason: 'blurry' },
        };

        await db.insert(entry);

        expect(prisma.staffActionLog.create).toHaveBeenCalledWith({
          data: {
            staffId: 'staff-1',
            action: 'bib.reject',
            targetType: 'race_entry',
            targetId: 'entry-1',
            detail: { reason: 'blurry' },
          },
        });
      });
    });

    describe('when the entry has no detail', () => {
      it('stores a database null for the detail', async () => {
        await db.insert({
          staffId: 'staff-1' as StaffId,
          action: 'proof.approve',
          targetType: 'auction',
          targetId: 'auction-1',
          detail: null,
        });

        expect(prisma.staffActionLog.create).toHaveBeenCalledWith({
          data: expect.objectContaining({ detail: Prisma.DbNull }),
        });
      });
    });
  });
});

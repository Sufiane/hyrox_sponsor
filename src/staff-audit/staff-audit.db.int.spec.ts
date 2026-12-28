import { Reflector } from '@nestjs/core';
import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import type { StaffId } from '../common/ids';
import type { PrismaService } from '../prisma/prisma.service';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../testing/throwaway-database';
import { StaffAudited } from './staff-audited.decorator';
import { StaffAuditDb } from './staff-audit.db';
import { StaffAuditInterceptor } from './staff-audit.interceptor';
import { StaffAuditService } from './staff-audit.service';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);

class ProbeController {
  @StaffAudited({ action: 'bib.reject', targetType: 'race_entry', targetParam: 'raceEntryId', bodyFields: ['reason'] })
  reject(): void {}
}

describe.skipIf(!reachable)('StaffAuditDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: StaffAuditDb;
  let staffId: StaffId;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new StaffAuditDb(prisma);
  });

  beforeEach(async () => {
    await prisma.staffActionLog.deleteMany();
    await prisma.staffMember.deleteMany();

    const staff = await prisma.staffMember.create({
      data: { name: 'Staff', email: 'staff@example.com', passwordHash: 'hash' },
    });

    staffId = staff.id as StaffId;
  });

  afterAll(async () => {
    await database.drop();
  });

  describe('insert', () => {
    describe('when the staff member exists', () => {
      it('persists the row with its detail', async () => {
        await db.insert({
          staffId,
          action: 'dispute.refund',
          targetType: 'dispute',
          targetId: 'dispute-1',
          detail: { resolutionNotes: 'valid' },
        });

        const rows = await prisma.staffActionLog.findMany();

        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
          staffId,
          action: 'dispute.refund',
          targetType: 'dispute',
          targetId: 'dispute-1',
          detail: { resolutionNotes: 'valid' },
        });
      });
    });

    describe('when the entry has no detail', () => {
      it('stores a database null', async () => {
        await db.insert({ staffId, action: 'proof.approve', targetType: 'auction', targetId: 'a-1', detail: null });

        const rows = await prisma.staffActionLog.findMany();

        expect(rows[0]?.detail).toBeNull();
      });
    });

    describe('when the staff member does not exist', () => {
      it('rejects on the foreign key', async () => {
        await expect(
          db.insert({ staffId: 'ghost' as StaffId, action: 'x', targetType: 'y', targetId: 'z', detail: null }),
        ).rejects.toThrow();
      });
    });
  });

  describe('through the interceptor', () => {
    describe('when a decorated handler succeeds', () => {
      it('writes one row for the route target', async () => {
        const interceptor = new StaffAuditInterceptor(new Reflector(), new StaffAuditService(db));
        const request = { staffId, params: { raceEntryId: 'entry-9' }, body: { reason: 'blurry', other: 'x' } };
        const context = {
          getHandler: (): unknown => ProbeController.prototype.reject,
          switchToHttp: (): { getRequest: () => typeof request } => ({ getRequest: () => request }),
        } as unknown as ExecutionContext;
        const next: CallHandler = { handle: () => of(undefined) };

        await lastValueFrom(interceptor.intercept(context, next));

        const rows = await prisma.staffActionLog.findMany();

        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
          staffId,
          action: 'bib.reject',
          targetType: 'race_entry',
          targetId: 'entry-9',
          detail: { reason: 'blurry' },
        });
      });
    });
  });
});

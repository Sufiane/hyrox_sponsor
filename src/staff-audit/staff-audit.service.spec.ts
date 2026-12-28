import { Logger } from '@nestjs/common';
import type { MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { StaffId } from '../common/ids';
import type { StaffAuditEntry } from './staff-audit-entry';
import type { StaffAuditDb } from './staff-audit.db';
import { StaffAuditService } from './staff-audit.service';

describe('StaffAuditService', () => {
  const entry: StaffAuditEntry = {
    staffId: 'staff-1' as StaffId,
    action: 'dispute.refund',
    targetType: 'dispute',
    targetId: 'dispute-1',
    detail: { resolutionNotes: 'valid' },
  };
  let db: DeepMockProxy<StaffAuditDb>;
  let service: StaffAuditService;
  let logError: MockInstance;

  beforeEach(() => {
    db = mockDeep<StaffAuditDb>();
    service = new StaffAuditService(db);
    logError = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('record', () => {
    describe('when the insert succeeds', () => {
      it('inserts the entry', async () => {
        db.insert.mockResolvedValue(undefined);

        await service.record(entry);

        expect(db.insert).toHaveBeenCalledWith(entry);
        expect(logError).not.toHaveBeenCalled();
      });
    });

    describe('when the insert fails', () => {
      beforeEach(() => {
        db.insert.mockRejectedValue(new Error('connection lost'));
      });

      it('does not throw', async () => {
        await expect(service.record(entry)).resolves.toBeUndefined();
      });

      it('logs the full entry at error level', async () => {
        await service.record(entry);

        expect(logError).toHaveBeenCalledWith(
          'staff_audit_write_failed staff=staff-1 action=dispute.refund target=dispute:dispute-1 detail={"resolutionNotes":"valid"}',
          expect.any(String),
        );
      });
    });
  });
});

import { Logger } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { RefreshTokenDb } from '../auth/refresh-token.db';
import type { StaffRefreshTokenDb } from '../staff-auth/staff-refresh-token.db';
import { TokenPurgeService } from './token-purge.service';

const now = new Date('2026-12-16T03:23:00Z');
const cutoff = new Date('2026-11-16T03:23:00Z');

describe('TokenPurgeService.execute', () => {
  let athleteDb: DeepMockProxy<RefreshTokenDb>;
  let staffDb: DeepMockProxy<StaffRefreshTokenDb>;
  let service: TokenPurgeService;
  let log: MockInstance;
  let warn: MockInstance;

  beforeEach(() => {
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    athleteDb = mockDeep<RefreshTokenDb>();
    staffDb = mockDeep<StaffRefreshTokenDb>();
    athleteDb.deleteExpiredBatch.mockResolvedValue(0);
    staffDb.deleteExpiredBatch.mockResolvedValue(0);
    service = new TokenPurgeService(athleteDb, staffDb);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when rows are expired', () => {
    beforeEach(() => {
      athleteDb.deleteExpiredBatch.mockResolvedValueOnce(4);
      staffDb.deleteExpiredBatch.mockResolvedValueOnce(2);
    });

    it('uses a cutoff 30 days before now for both tables', async () => {
      await service.execute(now);

      expect(athleteDb.deleteExpiredBatch).toHaveBeenCalledWith(cutoff, 1_000);
      expect(staffDb.deleteExpiredBatch).toHaveBeenCalledWith(cutoff, 1_000);
    });

    it('returns the totals and logs one summary line', async () => {
      const totals = await service.execute(now);

      expect(totals).toEqual({ athleteDeleted: 4, staffDeleted: 2 });
      expect(log).toHaveBeenCalledWith('refresh_token_purge athlete_deleted=4 staff_deleted=2');
    });
  });

  describe('when a batch returns fewer than the batch size', () => {
    beforeEach(() => {
      athleteDb.deleteExpiredBatch.mockResolvedValueOnce(1_000).mockResolvedValueOnce(10);
    });

    it('stops looping', async () => {
      const totals = await service.execute(now);

      expect(athleteDb.deleteExpiredBatch).toHaveBeenCalledTimes(2);
      expect(totals.athleteDeleted).toBe(1_010);
    });
  });

  describe('when batches stay full', () => {
    beforeEach(() => {
      athleteDb.deleteExpiredBatch.mockResolvedValue(1_000);
    });

    it('stops at the per-table batch cap', async () => {
      const totals = await service.execute(now);

      expect(athleteDb.deleteExpiredBatch).toHaveBeenCalledTimes(50);
      expect(totals.athleteDeleted).toBe(50_000);
    });
  });

  describe('when the athlete delete throws', () => {
    beforeEach(() => {
      athleteDb.deleteExpiredBatch.mockRejectedValue(new Error('db down'));
      staffDb.deleteExpiredBatch.mockResolvedValueOnce(3);
    });

    it('still purges staff tokens', async () => {
      const totals = await service.execute(now);

      expect(totals).toEqual({ athleteDeleted: 0, staffDeleted: 3 });
    });

    it('warns with the table and message', async () => {
      await service.execute(now);

      expect(warn).toHaveBeenCalledWith('refresh_token_purge_failed table=refresh_tokens db down');
    });
  });

  describe('when the staff delete throws', () => {
    beforeEach(() => {
      staffDb.deleteExpiredBatch.mockRejectedValue(new Error('db down'));
    });

    it('warns with the staff table', async () => {
      await service.execute(now);

      expect(warn).toHaveBeenCalledWith('refresh_token_purge_failed table=staff_refresh_tokens db down');
    });
  });

  describe('when nothing is deleted', () => {
    it('does not log a summary', async () => {
      await service.execute(now);

      expect(log).not.toHaveBeenCalled();
    });
  });
});

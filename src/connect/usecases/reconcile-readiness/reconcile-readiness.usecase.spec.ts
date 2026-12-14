import { Logger } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { athleteId } from '../../../common/ids';
import { stripeConnectAccountId } from '../../../common/stripe-ids';
import type { ConnectService } from '../../connect.service';
import { ReconcileReadinessUsecase } from './reconcile-readiness.usecase';
import type { ReadinessCandidate, ReconcileReadinessUsecaseDb } from './reconcile-readiness.usecase.db';

const now = new Date('2026-12-14T12:00:00.000Z');

function candidates(from: number, count: number): ReadinessCandidate[] {
  return Array.from({ length: count }, (_unused, index) => ({
    athleteId: athleteId(`ath-${String(from + index).padStart(4, '0')}`),
    accountId: stripeConnectAccountId(`acct_${from + index}`),
  }));
}

describe('ReconcileReadinessUsecase', () => {
  let db: DeepMockProxy<ReconcileReadinessUsecaseDb>;
  let connect: DeepMockProxy<ConnectService>;
  let usecase: ReconcileReadinessUsecase;
  let log: MockInstance;
  let warn: MockInstance;

  beforeEach(() => {
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    db = mockDeep<ReconcileReadinessUsecaseDb>();
    connect = mockDeep<ConnectService>();
    connect.syncReadiness.mockResolvedValue(undefined);
    usecase = new ReconcileReadinessUsecase(db, connect);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when nothing is stale', () => {
    beforeEach(() => {
      db.findStale.mockResolvedValue([]);
    });

    it('returns zero totals', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ scanned: 0, synced: 0, failed: 0 });
    });

    it('stays silent', async () => {
      await usecase.execute(now);

      expect(log).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    });
  });

  describe('when stale athletes exist', () => {
    beforeEach(() => {
      db.findStale.mockResolvedValue(candidates(1, 2));
    });

    it('syncs each account through the connect service', async () => {
      await usecase.execute(now);

      expect(connect.syncReadiness).toHaveBeenCalledWith('acct_1');
      expect(connect.syncReadiness).toHaveBeenCalledWith('acct_2');
    });

    it('logs the totals', async () => {
      await usecase.execute(now);

      expect(log).toHaveBeenCalledWith('connect_readiness_sweep scanned=2 synced=2 failed=0');
    });
  });

  describe('when one athlete fails', () => {
    beforeEach(() => {
      db.findStale.mockResolvedValue(candidates(1, 3));
      connect.syncReadiness.mockImplementation(async (accountId) => {
        if (accountId === 'acct_2') {
          throw new Error('stripe down');
        }
      });
    });

    it('continues with the rest', async () => {
      await usecase.execute(now);

      expect(connect.syncReadiness).toHaveBeenCalledTimes(3);
    });

    it('counts the failure and logs a coded warning', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ scanned: 3, synced: 2, failed: 1 });
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('connect_readiness_sweep_failed'));
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('acct_2'));
    });
  });

  describe('when more than one page is stale', () => {
    beforeEach(() => {
      db.findStale.mockResolvedValueOnce(candidates(1, 50)).mockResolvedValueOnce(candidates(51, 10));
    });

    it('pages by the last athlete id', async () => {
      await usecase.execute(now);

      expect(db.findStale).toHaveBeenNthCalledWith(1, now, 50, null);
      expect(db.findStale).toHaveBeenNthCalledWith(2, now, 50, 'ath-0050');
    });

    it('stops after a short page', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ scanned: 60, synced: 60, failed: 0 });
      expect(db.findStale).toHaveBeenCalledTimes(2);
    });
  });

  describe('when stale athletes exceed the per-run cap', () => {
    beforeEach(() => {
      db.findStale.mockImplementation(async (_now, limit) => candidates(1, limit));
    });

    it('stops at 200 athletes', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ scanned: 200, synced: 200, failed: 0 });
      expect(db.findStale).toHaveBeenCalledTimes(4);
    });
  });
});

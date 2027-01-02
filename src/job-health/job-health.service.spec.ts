import { Logger } from '@nestjs/common';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { AlertRouterService } from '../alerting/alert-router.service';
import { auctionId } from '../common/ids';
import type { JobHealthDb } from './job-health.db';
import { JobHealthService } from './job-health.service';
import { SIGNAL_CODES, type Probe, type SignalCode } from './job-health.signals';

const now = new Date('2026-12-12T12:00:00Z');
const empty: Probe = { count: 0, sample: [] };

function probes(overrides: Partial<Record<SignalCode, Probe>>): Record<SignalCode, Probe> {
  const base = Object.fromEntries(SIGNAL_CODES.map((code) => [code, empty])) as Record<SignalCode, Probe>;

  return { ...base, ...overrides };
}

describe('JobHealthService.check', () => {
  let db: DeepMockProxy<JobHealthDb>;
  let router: DeepMockProxy<AlertRouterService>;
  let service: JobHealthService;
  let log: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    db = mockDeep<JobHealthDb>();
    router = mockDeep<AlertRouterService>();
    service = new JobHealthService(db, router);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when nothing is breached', () => {
    beforeEach(() => {
      db.probeAll.mockResolvedValue(probes({}));
    });

    it('logs only the heartbeat', async () => {
      const count = await service.check(now);

      expect(count).toBe(0);
      expect(log).toHaveBeenCalledWith('job_health alerts=0 signals=10');
      expect(error).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    });
  });

  describe('when an error signal is breached', () => {
    beforeEach(() => {
      db.probeAll.mockResolvedValue(
        probes({
          settlement_stuck: {
            count: 3,
            sample: [
              { auctionId: auctionId('a1'), since: new Date('2026-12-12T10:25:00Z') },
              { auctionId: auctionId('a2'), since: new Date('2026-12-12T10:30:00Z') },
            ],
          },
        }),
      );
    });

    it('logs a coded error line', async () => {
      await service.check(now);

      expect(error).toHaveBeenCalledWith('job_alert code=settlement_stuck count=3 oldest_age_min=95 auctions=a1,a2');
    });

    it('still logs the heartbeat with the alert count', async () => {
      await service.check(now);

      expect(log).toHaveBeenCalledWith('job_health alerts=1 signals=10');
    });
  });

  describe('when a warn signal is breached', () => {
    beforeEach(() => {
      db.probeAll.mockResolvedValue(
        probes({
          payment_failed_recent: { count: 1, sample: [{ auctionId: auctionId('a3'), since: now }] },
        }),
      );
    });

    it('logs a coded warn line', async () => {
      await service.check(now);

      expect(warn).toHaveBeenCalledWith('job_alert code=payment_failed_recent count=1 oldest_age_min=0 auctions=a3');
    });
  });

  describe('when the probes throw', () => {
    beforeEach(() => {
      db.probeAll.mockRejectedValue(new Error('db down'));
    });

    it('rejects without logging a heartbeat', async () => {
      await expect(service.check(now)).rejects.toThrow('db down');
      expect(log).not.toHaveBeenCalled();
    });
  });

  describe('routing', () => {
    describe('when signals are breached', () => {
      beforeEach(() => {
        db.probeAll.mockResolvedValue(
          probes({
            settlement_stuck: {
              count: 3,
              sample: [{ auctionId: auctionId('a1'), since: new Date('2026-12-12T10:25:00Z') }],
            },
            payment_failed_recent: { count: 1, sample: [{ auctionId: auctionId('a3'), since: now }] },
          }),
        );
      });

      it('reconciles the candidates with the log text', async () => {
        await service.check(now);

        expect(router.reconcile).toHaveBeenCalledWith(
          [
            {
              code: 'settlement_stuck',
              severity: 'error',
              text: 'job_alert code=settlement_stuck count=3 oldest_age_min=95 auctions=a1',
            },
            {
              code: 'payment_failed_recent',
              severity: 'warn',
              text: 'job_alert code=payment_failed_recent count=1 oldest_age_min=0 auctions=a3',
            },
          ],
          now,
        );
      });
    });

    describe('when nothing is breached', () => {
      it('reconciles an empty list so recoveries fire', async () => {
        db.probeAll.mockResolvedValue(probes({}));

        await service.check(now);

        expect(router.reconcile).toHaveBeenCalledWith([], now);
      });
    });

    describe('when the probes throw', () => {
      it('does not reconcile', async () => {
        db.probeAll.mockRejectedValue(new Error('db down'));

        await expect(service.check(now)).rejects.toThrow('db down');

        expect(router.reconcile).not.toHaveBeenCalled();
      });
    });
  });
});

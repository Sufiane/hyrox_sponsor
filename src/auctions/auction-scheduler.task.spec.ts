import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { type Mock, type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { ErrorReporter } from '../observability/error-reporter';
import { AuctionSchedulerTask } from './auction-scheduler.task';
import { AuctionService, type LifecycleTickResult } from './auction.service';

const emptyResult: LifecycleTickResult = {
  materialized: 0,
  opened: 0,
  preOpenNudged: 0,
  heldNotified: 0,
  closedWithWinner: 0,
  closedNoSale: 0,
  paid: 0,
  paymentFailed: 0,
  handedOver: 0,
  settlementDeferred: 0,
  actionRequired: 0,
  recovered: 0,
  actionExpired: 0,
  recoveryDeferred: 0,
  paidOut: 0,
  payoutDeferred: 0,
  remindersSent: 0,
  forfeited: 0,
  expiryDeferred: 0,
  payoutRemindersSent: 0,
};

describe('AuctionSchedulerTask', () => {
  let service: DeepMockProxy<AuctionService>;
  let config: { get: Mock };
  let capture: Mock;
  let task: AuctionSchedulerTask;
  let log: MockInstance;
  let error: MockInstance;

  beforeEach(async () => {
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    service = mockDeep<AuctionService>();
    capture = vi.fn();
    config = { get: vi.fn() };
    config.get.mockReturnValue(true);
    service.runLifecycleTick.mockResolvedValue(emptyResult);
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuctionSchedulerTask,
        { provide: AuctionService, useValue: service },
        { provide: ConfigService, useValue: config },
        { provide: ErrorReporter, useValue: { capture } },
      ],
    }).compile();
    task = moduleRef.get(AuctionSchedulerTask);
    log.mockClear();
  });

  afterEach(() => {
    log.mockRestore();
    error.mockRestore();
  });

  describe('when the scheduler is enabled', () => {
    it('runs a lifecycle tick', async () => {
      await task.tick();

      expect(service.runLifecycleTick).toHaveBeenCalledOnce();
    });
  });

  describe('when the scheduler is disabled', () => {
    beforeEach(() => {
      config.get.mockReturnValue(false);
    });

    it('does not run', async () => {
      await task.tick();

      expect(service.runLifecycleTick).not.toHaveBeenCalled();
    });
  });

  describe('when the previous tick is still running', () => {
    it('skips the overlapping tick', async () => {
      let release: () => void = () => undefined;
      service.runLifecycleTick.mockReturnValueOnce(
        new Promise((resolve) => {
          release = (): void => resolve(emptyResult);
        }),
      );

      const first = task.tick();
      await task.tick();
      release();
      await first;

      expect(service.runLifecycleTick).toHaveBeenCalledOnce();
    });
  });

  describe('when the tick changes something', () => {
    beforeEach(() => {
      service.runLifecycleTick.mockResolvedValue({ ...emptyResult, opened: 9 });
    });

    it('logs the counts', async () => {
      await task.tick();

      expect(log).toHaveBeenCalledWith(expect.stringContaining('opened=9'));
    });
  });

  describe('when only a settlement was deferred', () => {
    beforeEach(() => {
      service.runLifecycleTick.mockResolvedValue({ ...emptyResult, settlementDeferred: 1 });
    });

    it('logs the counters including settlement', async () => {
      await task.tick();

      expect(log).toHaveBeenCalledWith(expect.stringContaining('settlementDeferred=1'));
    });
  });

  describe('when only a settlement is waiting for the bidder', () => {
    beforeEach(() => {
      service.runLifecycleTick.mockResolvedValue({ ...emptyResult, actionRequired: 2 });
    });

    it('logs the action required counter', async () => {
      await task.tick();

      expect(log).toHaveBeenCalledWith(expect.stringContaining('settlementDeferred=0 actionRequired=2'));
    });
  });

  describe('when only a payment action was resolved', () => {
    beforeEach(() => {
      service.runLifecycleTick.mockResolvedValue({
        ...emptyResult,
        recovered: 1,
        actionExpired: 2,
        recoveryDeferred: 3,
      });
    });

    it('logs the resolver counters', async () => {
      await task.tick();

      expect(log).toHaveBeenCalledWith(expect.stringContaining('recovered=1 actionExpired=2 recoveryDeferred=3'));
    });
  });

  describe('when only a payout was sent', () => {
    beforeEach(() => {
      service.runLifecycleTick.mockResolvedValue({ ...emptyResult, paidOut: 3, payoutDeferred: 2 });
    });

    it('logs the payout counters', async () => {
      await task.tick();

      expect(log).toHaveBeenCalledWith(expect.stringContaining('paidOut=3 payoutDeferred=2'));
    });
  });

  describe('when only an expiry was processed', () => {
    beforeEach(() => {
      service.runLifecycleTick.mockResolvedValue({ ...emptyResult, remindersSent: 1, forfeited: 2, expiryDeferred: 3 });
    });

    it('logs the expiry counters', async () => {
      await task.tick();

      expect(log).toHaveBeenCalledWith(expect.stringContaining('remindersSent=1 forfeited=2 expiryDeferred=3'));
    });
  });

  describe('when only a pre-open nudge was sent', () => {
    beforeEach(() => {
      service.runLifecycleTick.mockResolvedValue({ ...emptyResult, preOpenNudged: 2 });
    });

    it('logs the pre-open nudged count', async () => {
      await task.tick();

      expect(log).toHaveBeenCalledWith(expect.stringContaining('preOpenNudged=2'));
    });
  });

  describe('when only a held notification was sent', () => {
    beforeEach(() => {
      service.runLifecycleTick.mockResolvedValue({ ...emptyResult, heldNotified: 2 });
    });

    it('logs the held notified count', async () => {
      await task.tick();

      expect(log).toHaveBeenCalledWith(expect.stringContaining('heldNotified=2'));
    });
  });

  describe('when only payout reminders were sent', () => {
    beforeEach(() => {
      service.runLifecycleTick.mockResolvedValue({ ...emptyResult, payoutRemindersSent: 3 });
    });

    it('logs the payout reminders count', async () => {
      await task.tick();

      expect(log).toHaveBeenCalledWith(expect.stringContaining('payoutRemindersSent=3'));
    });
  });

  describe('when only an auction was handed over', () => {
    beforeEach(() => {
      service.runLifecycleTick.mockResolvedValue({ ...emptyResult, handedOver: 1 });
    });

    it('logs the handed over count', async () => {
      await task.tick();

      expect(log).toHaveBeenCalledWith(expect.stringContaining('handedOver=1'));
    });
  });

  describe('when the tick changes nothing', () => {
    it('stays quiet', async () => {
      await task.tick();

      expect(log).not.toHaveBeenCalled();
    });
  });

  describe('when the service throws', () => {
    beforeEach(() => {
      service.runLifecycleTick.mockRejectedValue(new Error('db down'));
    });

    it('swallows and logs the error', async () => {
      await expect(task.tick()).resolves.toBeUndefined();
      expect(error).toHaveBeenCalledWith(expect.stringContaining('db down'));
    });

    it('reports the error', async () => {
      await task.tick();

      expect(capture).toHaveBeenCalledExactlyOnceWith(new Error('db down'));
    });

    it('allows the next tick to run', async () => {
      await task.tick();
      service.runLifecycleTick.mockResolvedValue(emptyResult);
      await task.tick();

      expect(service.runLifecycleTick).toHaveBeenCalledTimes(2);
    });
  });
});

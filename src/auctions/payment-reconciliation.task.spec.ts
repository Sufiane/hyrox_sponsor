import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type Mock, type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { EnvironmentVariables } from '../config/env.validation';
import type { ErrorReporter } from '../observability/error-reporter';
import { AuctionService } from './auction.service';
import { PaymentReconciliationTask } from './payment-reconciliation.task';
import type { ReconcileTotals } from './usecases/reconcile-payments/reconcile-payments.usecase';

const totals: ReconcileTotals = { scanned: 4, canceled: 1, released: 0, voided: 2, flagged: 1, failed: 0 };

describe('PaymentReconciliationTask', () => {
  let service: DeepMockProxy<AuctionService>;
  let config: DeepMockProxy<ConfigService<EnvironmentVariables, true>>;
  let flag: Mock;
  let capture: Mock;
  let task: PaymentReconciliationTask;
  let log: MockInstance;
  let error: MockInstance;

  beforeEach(() => {
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    service = mockDeep<AuctionService>();
    config = mockDeep<ConfigService<EnvironmentVariables, true>>();
    flag = config.get as Mock;
    flag.mockReturnValue(true);
    service.runPaymentReconciliation.mockResolvedValue(totals);
    capture = vi.fn();
    task = new PaymentReconciliationTask(service, config, { capture } as unknown as ErrorReporter);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when enabled', () => {
    it('runs the sweep', async () => {
      await task.run();

      expect(service.runPaymentReconciliation).toHaveBeenCalledOnce();
    });
  });

  describe('when disabled', () => {
    beforeEach(() => {
      flag.mockReturnValue(false);
    });

    it('does not call the service', async () => {
      await task.run();

      expect(service.runPaymentReconciliation).not.toHaveBeenCalled();
    });
  });

  describe('when a run is in progress', () => {
    it('skips the overlapping run', async () => {
      let release: () => void = () => undefined;
      service.runPaymentReconciliation.mockReturnValueOnce(
        new Promise((resolve) => {
          release = (): void => resolve(totals);
        }),
      );

      const first = task.run();
      await task.run();
      release();
      await first;

      expect(service.runPaymentReconciliation).toHaveBeenCalledOnce();
    });
  });

  describe('when a run completes', () => {
    it('logs the totals', async () => {
      await task.run();

      expect(log).toHaveBeenCalledWith(
        'Payment reconciliation: scanned=4 canceled=1 released=0 voided=2 flagged=1 failed=0',
      );
    });
  });

  describe('when the service throws', () => {
    beforeEach(() => {
      service.runPaymentReconciliation.mockRejectedValueOnce(new Error('boom'));
    });

    it('reports the error', async () => {
      await task.run();

      expect(capture).toHaveBeenCalledExactlyOnceWith(new Error('boom'));
    });

    it('logs the error', async () => {
      await task.run();

      expect(error).toHaveBeenCalledWith(expect.stringContaining('boom'));
    });

    it('allows the next run', async () => {
      await task.run();
      await task.run();

      expect(service.runPaymentReconciliation).toHaveBeenCalledTimes(2);
    });
  });
});

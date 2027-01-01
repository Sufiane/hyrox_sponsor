import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type Mock, type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { EnvironmentVariables } from '../config/env.validation';
import type { ErrorReporter } from '../observability/error-reporter';
import { ConnectReadinessTask } from './connect-readiness.task';
import type { ReconcileReadinessUsecase } from './usecases/reconcile-readiness/reconcile-readiness.usecase';

describe('ConnectReadinessTask', () => {
  let usecase: DeepMockProxy<ReconcileReadinessUsecase>;
  let config: DeepMockProxy<ConfigService<EnvironmentVariables, true>>;
  let flag: Mock;
  let capture: Mock;
  let task: ConnectReadinessTask;
  let error: MockInstance;

  beforeEach(() => {
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    usecase = mockDeep<ReconcileReadinessUsecase>();
    config = mockDeep<ConfigService<EnvironmentVariables, true>>();
    flag = config.get as Mock;
    flag.mockReturnValue(true);
    usecase.execute.mockResolvedValue({ scanned: 0, synced: 0, failed: 0 });
    capture = vi.fn();
    task = new ConnectReadinessTask(usecase, config, { capture } as unknown as ErrorReporter);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when enabled', () => {
    it('runs the sweep', async () => {
      await task.run();

      expect(usecase.execute).toHaveBeenCalledOnce();
    });
  });

  describe('when disabled', () => {
    beforeEach(() => {
      flag.mockReturnValue(false);
    });

    it('does not run the sweep', async () => {
      await task.run();

      expect(flag).toHaveBeenCalledWith('PAYMENT_RECONCILIATION_ENABLED', { infer: true });
      expect(usecase.execute).not.toHaveBeenCalled();
    });
  });

  describe('when a run is in progress', () => {
    it('skips the overlapping run', async () => {
      let release: () => void = () => undefined;
      usecase.execute.mockReturnValueOnce(
        new Promise((resolve) => {
          release = (): void => resolve({ scanned: 0, synced: 0, failed: 0 });
        }),
      );

      const first = task.run();
      await task.run();
      release();
      await first;

      expect(usecase.execute).toHaveBeenCalledOnce();
    });
  });

  describe('when the sweep throws', () => {
    beforeEach(() => {
      usecase.execute.mockRejectedValueOnce(new Error('boom'));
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

      expect(usecase.execute).toHaveBeenCalledTimes(2);
    });
  });
});

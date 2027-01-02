import { Logger } from '@nestjs/common';
import { type Mock } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { AlertRouterService } from '../alerting/alert-router.service';
import { JobHealthService } from './job-health.service';
import { JobHealthTask } from './job-health.task';

describe('JobHealthTask', () => {
  let service: DeepMockProxy<JobHealthService>;
  let router: DeepMockProxy<AlertRouterService>;
  let config: { get: Mock };
  let task: JobHealthTask;
  let error: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    service = mockDeep<JobHealthService>();
    config = { get: vi.fn().mockReturnValue(true) };
    router = mockDeep<AlertRouterService>();
    task = new JobHealthTask(service, router, config as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when the monitor is disabled', () => {
    beforeEach(() => {
      config.get.mockReturnValue(false);
    });

    it('does not check', async () => {
      await task.tick();

      expect(service.check).not.toHaveBeenCalled();
    });
  });

  describe('when enabled', () => {
    it('checks once with the current time', async () => {
      await task.tick();

      expect(service.check).toHaveBeenCalledTimes(1);
      expect(service.check).toHaveBeenCalledWith(expect.any(Date));
    });
  });

  describe('when a check is still running', () => {
    it('skips the overlapping tick', async () => {
      let release: () => void = () => undefined;

      service.check.mockReturnValue(
        new Promise<number>((resolve) => {
          release = (): void => resolve(0);
        }),
      );

      const first = task.tick();

      await task.tick();
      release();
      await first;

      expect(service.check).toHaveBeenCalledTimes(1);
    });
  });

  describe('when the check throws', () => {
    beforeEach(() => {
      service.check.mockRejectedValue(new Error('db down'));
    });

    it('logs job_health_probe_failed and keeps running', async () => {
      await task.tick();

      expect(error).toHaveBeenCalledWith('job_health_probe_failed: db down');

      await task.tick();

      expect(service.check).toHaveBeenCalledTimes(2);
    });

    it('raises job_health_probe_failed without the error message', async () => {
      await task.tick();

      expect(router.raise).toHaveBeenCalledWith(
        {
          code: 'job_health_probe_failed',
          severity: 'error',
          text: 'job_health_probe_failed: job monitor could not run its probes',
        },
        expect.any(Date),
      );
      expect(router.reconcile).not.toHaveBeenCalled();
    });
  });

  describe('when the check succeeds', () => {
    it('does not raise', async () => {
      await task.tick();

      expect(router.raise).not.toHaveBeenCalled();
    });
  });
});

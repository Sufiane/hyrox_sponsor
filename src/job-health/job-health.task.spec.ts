import { Logger } from '@nestjs/common';
import { type Mock } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { JobHealthService } from './job-health.service';
import type { ErrorReporter } from '../observability/error-reporter';
import { JobHealthTask } from './job-health.task';

describe('JobHealthTask', () => {
  let service: DeepMockProxy<JobHealthService>;
  let config: { get: Mock };
  let capture: Mock;
  let task: JobHealthTask;
  let error: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    service = mockDeep<JobHealthService>();
    config = { get: vi.fn().mockReturnValue(true) };
    capture = vi.fn();
    task = new JobHealthTask(service, config as never, { capture } as unknown as ErrorReporter);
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

    it('reports the error', async () => {
      await task.tick();

      expect(capture).toHaveBeenCalledExactlyOnceWith(new Error('db down'));
    });

    it('logs job_health_probe_failed and keeps running', async () => {
      await task.tick();

      expect(error).toHaveBeenCalledWith('job_health_probe_failed: db down');

      await task.tick();

      expect(service.check).toHaveBeenCalledTimes(2);
    });
  });
});

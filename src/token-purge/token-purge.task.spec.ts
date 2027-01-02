import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type Mock, type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { EnvironmentVariables } from '../config/env.validation';
import type { ErrorReporter } from '../observability/error-reporter';
import type { TokenPurgeService } from './token-purge.service';
import { TokenPurgeTask } from './token-purge.task';

describe('TokenPurgeTask', () => {
  let service: DeepMockProxy<TokenPurgeService>;
  let config: DeepMockProxy<ConfigService<EnvironmentVariables, true>>;
  let flag: Mock;
  let capture: Mock;
  let task: TokenPurgeTask;
  let error: MockInstance;

  beforeEach(() => {
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    service = mockDeep<TokenPurgeService>();
    config = mockDeep<ConfigService<EnvironmentVariables, true>>();
    flag = config.get as Mock;
    flag.mockReturnValue(true);
    service.execute.mockResolvedValue({ athleteDeleted: 0, staffDeleted: 0 });
    capture = vi.fn();
    task = new TokenPurgeTask(service, config, { capture } as unknown as ErrorReporter);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when enabled', () => {
    it('runs the purge with the current time', async () => {
      await task.run();

      expect(service.execute).toHaveBeenCalledExactlyOnceWith(expect.any(Date));
    });
  });

  describe('when disabled', () => {
    beforeEach(() => {
      flag.mockReturnValue(false);
    });

    it('does not run the purge', async () => {
      await task.run();

      expect(flag).toHaveBeenCalledWith('TOKEN_PURGE_ENABLED', { infer: true });
      expect(service.execute).not.toHaveBeenCalled();
    });
  });

  describe('when a run is in progress', () => {
    it('skips the overlapping run', async () => {
      let release: () => void = () => undefined;

      service.execute.mockReturnValueOnce(
        new Promise((resolve) => {
          release = (): void => resolve({ athleteDeleted: 0, staffDeleted: 0 });
        }),
      );

      const first = task.run();

      await task.run();
      release();
      await first;

      expect(service.execute).toHaveBeenCalledOnce();
    });
  });

  describe('when the purge throws', () => {
    beforeEach(() => {
      service.execute.mockRejectedValueOnce(new Error('boom'));
    });

    it('reports the error', async () => {
      await task.run();

      expect(capture).toHaveBeenCalledExactlyOnceWith(new Error('boom'));
    });

    it('logs refresh_token_purge_error', async () => {
      await task.run();

      expect(error).toHaveBeenCalledWith('refresh_token_purge_error boom');
    });

    it('allows the next run', async () => {
      await task.run();
      await task.run();

      expect(service.execute).toHaveBeenCalledTimes(2);
    });
  });
});

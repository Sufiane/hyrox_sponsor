import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { HealthDb } from './health.db';
import { HealthService } from './health.service';

const TIMEOUT_MILLIS = 2_000;

describe('HealthService.ready', () => {
  let db: DeepMockProxy<HealthDb>;
  let service: HealthService;
  let warn: MockInstance;

  beforeEach(() => {
    vi.useFakeTimers();
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    db = mockDeep<HealthDb>();
    service = new HealthService(db);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('when the ping resolves', () => {
    beforeEach(() => {
      db.ping.mockResolvedValue(undefined);
    });

    it('resolves without warning', async () => {
      await expect(service.ready()).resolves.toBeUndefined();
      expect(warn).not.toHaveBeenCalled();
    });

    it('leaves no pending timer', async () => {
      await service.ready();

      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe('when the ping rejects', () => {
    beforeEach(() => {
      db.ping.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.5:5432'));
    });

    it('throws a 503 with the snake_case code only', async () => {
      const error = await service.ready().catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ServiceUnavailableException);
      expect((error as ServiceUnavailableException).getResponse()).toMatchObject({ message: 'db_unavailable' });
      expect((error as ServiceUnavailableException).message).not.toContain('ECONNREFUSED');
    });

    it('logs the cause', async () => {
      await service.ready().catch(() => undefined);

      expect(warn).toHaveBeenCalledWith(expect.stringContaining('ECONNREFUSED'));
    });

    it('leaves no pending timer', async () => {
      await service.ready().catch(() => undefined);

      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe('when the ping never settles', () => {
    beforeEach(() => {
      db.ping.mockReturnValue(new Promise<void>(() => undefined));
    });

    it('throws a 503 after the timeout', async () => {
      const outcome = service.ready().catch((caught: unknown) => caught);

      await vi.advanceTimersByTimeAsync(TIMEOUT_MILLIS);

      expect(await outcome).toBeInstanceOf(ServiceUnavailableException);
    });

    it('logs the timeout', async () => {
      const outcome = service.ready().catch(() => undefined);

      await vi.advanceTimersByTimeAsync(TIMEOUT_MILLIS);
      await outcome;

      expect(warn).toHaveBeenCalledWith(expect.stringContaining('timeout'));
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});

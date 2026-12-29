import { APP_GUARD } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { HealthController } from './health.controller';
import { HealthDb } from './health.db';
import { HealthService } from './health.service';

const THROTTLE_LIMIT = 3;
const REQUESTS = THROTTLE_LIMIT * 3;

async function startApp(ping: () => Promise<void>): Promise<{ app: NestExpressApplication; baseUrl: string }> {
  const moduleRef = await Test.createTestingModule({
    imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: THROTTLE_LIMIT }])],
    controllers: [HealthController],
    providers: [
      HealthService,
      { provide: HealthDb, useValue: { ping } },
      { provide: APP_GUARD, useClass: ThrottlerGuard },
    ],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();

  await app.listen(0);

  return { app, baseUrl: await app.getUrl() };
}

async function getMany(baseUrl: string, path: string, count: number): Promise<number[]> {
  const statuses: number[] = [];

  for (let i = 0; i < count; i++) {
    statuses.push((await fetch(`${baseUrl}${path}`)).status);
  }

  return statuses;
}

describe('health endpoints', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let ping: ReturnType<typeof vi.fn<() => Promise<void>>>;

  beforeEach(() => {
    ping = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  });

  afterEach(async () => {
    await app.close();
  });

  describe('GET /health', () => {
    beforeEach(async () => {
      ({ app, baseUrl } = await startApp(ping));
    });

    describe('when called with no credentials', () => {
      it('returns ok without touching the database', async () => {
        const response = await fetch(`${baseUrl}/health`);

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ status: 'ok' });
        expect(ping).not.toHaveBeenCalled();
      });
    });

    describe('when called more times than the throttle limit', () => {
      it('never throttles', async () => {
        const statuses = await getMany(baseUrl, '/health', REQUESTS);

        expect(statuses).toEqual(Array(REQUESTS).fill(200));
      });
    });
  });

  describe('GET /ready', () => {
    describe('when the database answers', () => {
      beforeEach(async () => {
        ({ app, baseUrl } = await startApp(ping));
      });

      it('returns ok with no-store', async () => {
        const response = await fetch(`${baseUrl}/ready`);

        expect(response.status).toBe(200);
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(await response.json()).toEqual({ status: 'ok' });
      });

      it('never throttles', async () => {
        const statuses = await getMany(baseUrl, '/ready', REQUESTS);

        expect(statuses).toEqual(Array(REQUESTS).fill(200));
      });
    });

    describe('when the database rejects', () => {
      beforeEach(async () => {
        ping.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.5:5432'));
        ({ app, baseUrl } = await startApp(ping));
      });

      it('returns the bare 503 body', async () => {
        const response = await fetch(`${baseUrl}/ready`);
        const text = await response.text();

        expect(response.status).toBe(503);
        expect(JSON.parse(text)).toEqual({ statusCode: 503, message: 'db_unavailable', error: 'Service Unavailable' });
        expect(text).not.toContain('ECONNREFUSED');
      });
    });

    describe('when the ping never settles', () => {
      beforeEach(async () => {
        ping.mockReturnValue(new Promise<void>(() => undefined));
        ({ app, baseUrl } = await startApp(ping));
      });

      it('returns 503 after the timeout', async () => {
        const response = await fetch(`${baseUrl}/ready`);

        expect(response.status).toBe(503);
      }, 5_000);
    });
  });
});

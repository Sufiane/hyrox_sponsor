import { APP_GUARD } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { GoneError } from '../common/domain-error';
import { DomainErrorFilter } from '../common/domain-error.filter';
import type { Cents } from '../common/money';
import { stripePaymentMethodId } from '../common/stripe-ids';
import { applyTrustProxy } from '../common/trust-proxy';
import { createValidationPipe } from '../common/validation-pipe';
import { AuctionService } from './auction.service';
import { PaymentRecoveryController } from './payment-recovery.controller';

const session = {
  amountCents: 5_000 as Cents,
  zone: 'LEFT_PEC',
  raceName: 'Hyrox Zagreb',
  deadlineAt: new Date('2026-12-13T12:00:00.000Z'),
  clientSecret: 'pi_1_secret_abc',
  paymentMethodId: stripePaymentMethodId('pm_1'),
};

async function startApp(service: {
  openPaymentRecovery: ReturnType<typeof vi.fn>;
}): Promise<{ app: NestExpressApplication; baseUrl: string }> {
  const moduleRef = await Test.createTestingModule({
    imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 60 }])],
    controllers: [PaymentRecoveryController],
    providers: [
      { provide: APP_GUARD, useClass: ThrottlerGuard },
      { provide: AuctionService, useValue: service },
    ],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();

  app.useGlobalFilters(new DomainErrorFilter({ capture: vi.fn() }));
  app.useGlobalPipes(createValidationPipe());
  applyTrustProxy(app, 1);
  await app.listen(0);

  return { app, baseUrl: await app.getUrl() };
}

function post(baseUrl: string, body: unknown, forwardedFor = '203.0.113.1'): Promise<Response> {
  return fetch(`${baseUrl}/payment-recoveries/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': forwardedFor },
    body: JSON.stringify(body),
  });
}

describe('PaymentRecoveryController', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let service: { openPaymentRecovery: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    service = { openPaymentRecovery: vi.fn().mockResolvedValue(session) };
    ({ app, baseUrl } = await startApp(service));
  });

  afterEach(async () => {
    await app.close();
  });

  describe('when the body is valid', () => {
    it('responds 200 with the session and no-store', async () => {
      const response = await post(baseUrl, { token: 'a.b.c' });

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      await expect(response.json()).resolves.toEqual({
        amountCents: 5_000,
        zone: 'LEFT_PEC',
        raceName: 'Hyrox Zagreb',
        deadlineAt: '2026-12-13T12:00:00.000Z',
        clientSecret: 'pi_1_secret_abc',
        paymentMethodId: 'pm_1',
      });
    });

    it('passes the token and the current time to the service', async () => {
      await post(baseUrl, { token: 'a.b.c' });

      expect(service.openPaymentRecovery).toHaveBeenCalledWith('a.b.c', expect.any(Date));
    });
  });

  describe.each([
    ['empty token', { token: '' }],
    ['token over 1024 characters', { token: 'a'.repeat(1025) }],
    ['missing token', {}],
    ['unknown field', { token: 'a.b.c', extra: 1 }],
  ])('when the body has %s', (_name, body) => {
    it('responds 400 validation_failed', async () => {
      const response = await post(baseUrl, body);

      expect(response.status).toBe(400);
      expect(service.openPaymentRecovery).not.toHaveBeenCalled();
    });
  });

  describe('when the recovery is closed', () => {
    it('responds 410', async () => {
      service.openPaymentRecovery.mockRejectedValue(new GoneError('recovery_closed'));

      const response = await post(baseUrl, { token: 'a.b.c' });

      expect(response.status).toBe(410);
      await expect(response.json()).resolves.toEqual(expect.objectContaining({ message: 'recovery_closed' }));
    });
  });

  describe('when called an 11th time in a minute', () => {
    it('responds 429', async () => {
      const statuses: number[] = [];

      for (let i = 0; i < 11; i++) {
        statuses.push((await post(baseUrl, { token: 'a.b.c' }, '203.0.113.9')).status);
      }

      expect(statuses.slice(0, 10)).toEqual(Array(10).fill(200));
      expect(statuses[10]).toBe(429);
    });
  });
});

import { ConflictException, NotFoundException } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { BidderToken } from '../common/bidder-token';
import { ConflictError, InvalidValueError, UnauthorizedError } from '../common/domain-error';
import { DomainErrorFilter } from '../common/domain-error.filter';
import { applyTrustProxy } from '../common/trust-proxy';
import { createValidationPipe } from '../common/validation-pipe';
import { BidderController } from './bidder.controller';
import { BidderService } from './bidder.service';

const WINDOW_MS = 60_000;
const GLOBAL_LIMIT = 60;
const SETUP_LIMIT = 10;
const TOKEN_LIMIT = 10;
const RECOVERY_REQUEST_LIMIT = 5;
const RECOVERY_REDEMPTION_LIMIT = 10;
const VALID_RECOVERY_TOKEN = 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0U_-';

const setupResult = {
  clientSecret: 'seti_secret',
  bidderToken: 'signed.token' as BidderToken,
  bidderTokenExpiresAt: new Date('2026-11-16T12:00:00.000Z'),
};

const reissueResult = {
  bidderToken: 'new.signed.token' as BidderToken,
  bidderTokenExpiresAt: new Date('2026-11-29T12:00:00.000Z'),
};

type BidderServiceMock = {
  createPaymentSetup: ReturnType<typeof vi.fn>;
  reissueToken: ReturnType<typeof vi.fn>;
  requestRecovery: ReturnType<typeof vi.fn>;
  redeemRecovery: ReturnType<typeof vi.fn>;
};

async function startApp(service: BidderServiceMock): Promise<{ app: NestExpressApplication; baseUrl: string }> {
  const moduleRef = await Test.createTestingModule({
    imports: [ThrottlerModule.forRoot([{ ttl: WINDOW_MS, limit: GLOBAL_LIMIT }])],
    controllers: [BidderController],
    providers: [
      { provide: APP_GUARD, useClass: ThrottlerGuard },
      { provide: BidderService, useValue: service },
    ],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();

  app.useGlobalFilters(new DomainErrorFilter({ capture: vi.fn() }));
  app.useGlobalPipes(createValidationPipe());
  applyTrustProxy(app, 1);
  await app.listen(0);

  return { app, baseUrl: await app.getUrl() };
}

function postTo(path: string, baseUrl: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.1', ...headers },
    body: JSON.stringify(body),
  });
}

function post(baseUrl: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return postTo('/bidders/setup-intents', baseUrl, body, headers);
}

function postToken(baseUrl: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return postTo('/bidders/tokens', baseUrl, body, headers);
}

async function postMany(baseUrl: string, forwardedFor: string, count: number): Promise<number[]> {
  const statuses: number[] = [];

  for (let i = 0; i < count; i++) {
    const response = await post(baseUrl, { email: 'jamie@x.com' }, { 'X-Forwarded-For': forwardedFor });

    statuses.push(response.status);
  }

  return statuses;
}

describe('BidderController', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let createPaymentSetup: ReturnType<typeof vi.fn>;
  let reissueToken: ReturnType<typeof vi.fn>;
  let requestRecovery: ReturnType<typeof vi.fn>;
  let redeemRecovery: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    createPaymentSetup = vi.fn().mockResolvedValue(setupResult);
    reissueToken = vi.fn().mockResolvedValue(reissueResult);
    requestRecovery = vi.fn().mockResolvedValue(undefined);
    redeemRecovery = vi.fn().mockResolvedValue(reissueResult);
    ({ app, baseUrl } = await startApp({ createPaymentSetup, reissueToken, requestRecovery, redeemRecovery }));
  });

  afterEach(async () => {
    await app.close();
  });

  describe('when the request is valid', () => {
    it('returns 201 with the response shape and no-store', async () => {
      const response = await post(baseUrl, { email: 'jamie@x.com' }, { 'X-Bidder-Token': 'raw.token.value' });

      expect(response.status).toBe(201);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.json()).toEqual({
        clientSecret: 'seti_secret',
        bidderToken: 'signed.token',
        bidderTokenExpiresAt: '2026-11-16T12:00:00.000Z',
      });
      expect(createPaymentSetup).toHaveBeenCalledWith({ email: 'jamie@x.com', bidderToken: 'raw.token.value' });
    });
  });

  describe('when no token header is sent', () => {
    it('passes an undefined token to the service', async () => {
      await post(baseUrl, { email: 'jamie@x.com' });

      expect(createPaymentSetup).toHaveBeenCalledWith({ email: 'jamie@x.com', bidderToken: undefined });
    });
  });

  describe('when the body has an unknown field', () => {
    it('returns 400 validation_failed without calling the service', async () => {
      const response = await post(baseUrl, { email: 'jamie@x.com', bidderId: 'bidder-1' });

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ message: 'validation_failed' });
      expect(createPaymentSetup).not.toHaveBeenCalled();
    });
  });

  describe('when the email is not an email', () => {
    it('returns 400 validation_failed', async () => {
      const response = await post(baseUrl, { email: 'nope' });

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ message: 'validation_failed' });
    });
  });

  describe('when the service rejects with bidder_token_required', () => {
    beforeEach(() => {
      createPaymentSetup.mockRejectedValue(new UnauthorizedError('bidder_token_required'));
    });

    it('returns 401 with the Nest body shape', async () => {
      const response = await post(baseUrl, { email: 'jamie@x.com' });

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({
        statusCode: 401,
        message: 'bidder_token_required',
        error: 'Unauthorized',
      });
    });
  });

  describe('when the service rejects with email_invalid', () => {
    beforeEach(() => {
      createPaymentSetup.mockRejectedValue(new InvalidValueError('email_invalid'));
    });

    it('returns 400 with the code', async () => {
      const response = await post(baseUrl, { email: 'jamie@x.com' });

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ message: 'email_invalid' });
    });
  });

  describe('when the service rejects with bidder_stripe_customer_conflict', () => {
    beforeEach(() => {
      createPaymentSetup.mockRejectedValue(new ConflictException('bidder_stripe_customer_conflict'));
    });

    it('returns 409 with the code', async () => {
      const response = await post(baseUrl, { email: 'jamie@x.com' });

      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ message: 'bidder_stripe_customer_conflict' });
    });
  });

  describe('when the service rejects with bidder_not_found', () => {
    beforeEach(() => {
      createPaymentSetup.mockRejectedValue(new NotFoundException('bidder_not_found'));
    });

    it('returns 404 with the code', async () => {
      const response = await post(baseUrl, { email: 'jamie@x.com' });

      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ message: 'bidder_not_found' });
    });
  });

  describe('when one client sends eleven requests in a minute', () => {
    it('accepts the first ten and throttles the eleventh', async () => {
      const statuses = await postMany(baseUrl, '203.0.113.1', SETUP_LIMIT + 1);

      expect(statuses.slice(0, SETUP_LIMIT)).toEqual(Array(SETUP_LIMIT).fill(201));
      expect(statuses[SETUP_LIMIT]).toBe(429);
    });
  });

  describe('when two clients behind one trusted hop each send ten requests', () => {
    it('gives each client its own bucket', async () => {
      const first = await postMany(baseUrl, '203.0.113.1', SETUP_LIMIT);
      const second = await postMany(baseUrl, '203.0.113.2', SETUP_LIMIT);

      expect([...first, ...second]).toEqual(Array(SETUP_LIMIT * 2).fill(201));
    });
  });

  describe('POST /bidders/tokens', () => {
    const body = { setupIntentClientSecret: 'seti_1AbC_secret_XyZ' };

    describe('when the request is valid', () => {
      it('returns 201 with the token and no-store', async () => {
        const response = await postToken(baseUrl, body, { 'X-Bidder-Token': 'old.token.value' });

        expect(response.status).toBe(201);
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(await response.json()).toEqual({
          bidderToken: 'new.signed.token',
          bidderTokenExpiresAt: '2026-11-29T12:00:00.000Z',
        });
        expect(reissueToken).toHaveBeenCalledWith({
          bidderToken: 'old.token.value',
          setupIntentClientSecret: 'seti_1AbC_secret_XyZ',
        });
      });
    });

    describe('when no token header is sent', () => {
      it('passes an undefined token to the service', async () => {
        await postToken(baseUrl, body);

        expect(reissueToken).toHaveBeenCalledWith({
          bidderToken: undefined,
          setupIntentClientSecret: 'seti_1AbC_secret_XyZ',
        });
      });
    });

    describe('when the client secret has the wrong shape', () => {
      it('returns 400 validation_failed without calling the service', async () => {
        const response = await postToken(baseUrl, { setupIntentClientSecret: 'pi_1_secret_x' });

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ message: 'validation_failed' });
        expect(reissueToken).not.toHaveBeenCalled();
      });
    });

    describe('when the client secret is too long', () => {
      it('returns 400 validation_failed', async () => {
        const response = await postToken(baseUrl, { setupIntentClientSecret: `seti_1_secret_${'x'.repeat(256)}` });

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ message: 'validation_failed' });
      });
    });

    describe('when the client secret is missing', () => {
      it('returns 400 validation_failed', async () => {
        const response = await postToken(baseUrl, {});

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ message: 'validation_failed' });
      });
    });

    describe('when the body has an unknown field', () => {
      it('returns 400 validation_failed without calling the service', async () => {
        const response = await postToken(baseUrl, { ...body, bidderId: 'bidder-1' });

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ message: 'validation_failed' });
        expect(reissueToken).not.toHaveBeenCalled();
      });
    });

    describe('when the service rejects with bidder_token_required', () => {
      beforeEach(() => {
        reissueToken.mockRejectedValue(new UnauthorizedError('bidder_token_required'));
      });

      it('returns 401 with the code', async () => {
        const response = await postToken(baseUrl, body);

        expect(response.status).toBe(401);
        expect(await response.json()).toMatchObject({ message: 'bidder_token_required' });
      });
    });

    describe('when the service rejects with setup_intent_not_succeeded', () => {
      beforeEach(() => {
        reissueToken.mockRejectedValue(new ConflictError('setup_intent_not_succeeded'));
      });

      it('returns 409 with the code', async () => {
        const response = await postToken(baseUrl, body);

        expect(response.status).toBe(409);
        expect(await response.json()).toMatchObject({ message: 'setup_intent_not_succeeded' });
      });
    });

    describe('when the service rejects with card_not_saved', () => {
      beforeEach(() => {
        reissueToken.mockRejectedValue(new ConflictError('card_not_saved'));
      });

      it('returns 409 with the code', async () => {
        const response = await postToken(baseUrl, body);

        expect(response.status).toBe(409);
        expect(await response.json()).toMatchObject({ message: 'card_not_saved' });
      });
    });

    describe('when one client sends eleven requests in a minute', () => {
      it('accepts the first ten and throttles the eleventh', async () => {
        const statuses: number[] = [];

        for (let i = 0; i < TOKEN_LIMIT + 1; i++) {
          const response = await postToken(baseUrl, body, { 'X-Forwarded-For': '203.0.113.9' });

          statuses.push(response.status);
        }

        expect(statuses.slice(0, TOKEN_LIMIT)).toEqual(Array(TOKEN_LIMIT).fill(201));
        expect(statuses[TOKEN_LIMIT]).toBe(429);
      });
    });
  });

  describe('POST /bidders/recovery-requests', () => {
    function postRecovery(body: unknown, headers: Record<string, string> = {}): Promise<Response> {
      return postTo('/bidders/recovery-requests', baseUrl, body, headers);
    }

    describe('when the email is valid', () => {
      it('returns 202 recovery_pending with no-store and passes the email on', async () => {
        const response = await postRecovery({ email: 'jamie@x.com' });

        expect(response.status).toBe(202);
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(await response.json()).toEqual({ status: 'recovery_pending' });
        expect(requestRecovery).toHaveBeenCalledWith({ email: 'jamie@x.com' });
      });
    });

    describe('when the email is not an email', () => {
      it('returns 400 validation_failed without calling the service', async () => {
        const response = await postRecovery({ email: 'nope' });

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ message: 'validation_failed' });
        expect(requestRecovery).not.toHaveBeenCalled();
      });
    });

    describe('when the body has an unknown field', () => {
      it('returns 400 validation_failed', async () => {
        const response = await postRecovery({ email: 'jamie@x.com', bidderId: 'bidder-1' });

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ message: 'validation_failed' });
      });
    });

    describe('when one client sends six requests in a minute', () => {
      it('accepts the first five and throttles the sixth', async () => {
        const statuses: number[] = [];

        for (let i = 0; i < RECOVERY_REQUEST_LIMIT + 1; i++) {
          const response = await postRecovery({ email: 'jamie@x.com' }, { 'X-Forwarded-For': '203.0.113.20' });

          statuses.push(response.status);
        }

        expect(statuses.slice(0, RECOVERY_REQUEST_LIMIT)).toEqual(Array(RECOVERY_REQUEST_LIMIT).fill(202));
        expect(statuses[RECOVERY_REQUEST_LIMIT]).toBe(429);
      });
    });
  });

  describe('POST /bidders/recovery-redemptions', () => {
    function postRedeem(body: unknown, headers: Record<string, string> = {}): Promise<Response> {
      return postTo('/bidders/recovery-redemptions', baseUrl, body, headers);
    }

    describe('when the token is valid', () => {
      it('returns 201 with the token, its expiry and no-store', async () => {
        const response = await postRedeem({ token: VALID_RECOVERY_TOKEN });

        expect(response.status).toBe(201);
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(await response.json()).toEqual({
          bidderToken: 'new.signed.token',
          bidderTokenExpiresAt: '2026-11-29T12:00:00.000Z',
        });
        expect(redeemRecovery).toHaveBeenCalledWith({ token: VALID_RECOVERY_TOKEN });
      });
    });

    describe('when the service rejects the link', () => {
      it('returns 401 bidder_recovery_link_invalid with no-store', async () => {
        redeemRecovery.mockRejectedValue(new UnauthorizedError('bidder_recovery_link_invalid'));

        const response = await postRedeem({ token: VALID_RECOVERY_TOKEN });

        expect(response.status).toBe(401);
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(await response.json()).toMatchObject({ message: 'bidder_recovery_link_invalid' });
      });
    });

    describe.each([
      ['too short', 'abc'],
      ['too long', `${VALID_RECOVERY_TOKEN}x`],
      ['badly encoded', `${VALID_RECOVERY_TOKEN.slice(0, 42)}!`],
    ])('when the token is %s', (_label, token) => {
      it('returns 400 validation_failed without calling the service', async () => {
        const response = await postRedeem({ token });

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ message: 'validation_failed' });
        expect(redeemRecovery).not.toHaveBeenCalled();
      });
    });

    describe('when the body has an unknown field', () => {
      it('returns 400 validation_failed', async () => {
        const response = await postRedeem({ token: VALID_RECOVERY_TOKEN, bidderId: 'bidder-1' });

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ message: 'validation_failed' });
      });
    });

    describe('when one client sends eleven requests in a minute', () => {
      it('accepts the first ten and throttles the eleventh', async () => {
        const statuses: number[] = [];

        for (let i = 0; i < RECOVERY_REDEMPTION_LIMIT + 1; i++) {
          const response = await postRedeem({ token: VALID_RECOVERY_TOKEN }, { 'X-Forwarded-For': '203.0.113.30' });

          statuses.push(response.status);
        }

        expect(statuses.slice(0, RECOVERY_REDEMPTION_LIMIT)).toEqual(Array(RECOVERY_REDEMPTION_LIMIT).fill(201));
        expect(statuses[RECOVERY_REDEMPTION_LIMIT]).toBe(429);
      });
    });
  });
});

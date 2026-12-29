import { createPaymentRecoveryApi } from './payment-recovery-api.ts';

const BASE_URL = 'http://api.test';
const TOKEN = 'jwt.token.value';
const SESSION = {
  amountCents: 125_000,
  zone: 'LEFT_PEC',
  raceName: 'Hyrox Paris',
  deadlineAt: '2026-12-30T20:14:00.000Z',
  clientSecret: 'pi_1_secret_2',
  paymentMethodId: 'pm_1',
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('createPaymentRecoveryApi', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const api = createPaymentRecoveryApi(BASE_URL, fetchMock);

  beforeEach(() => {
    fetchMock.mockReset();
  });

  describe('when the backend answers 200', () => {
    beforeEach(() => {
      fetchMock.mockResolvedValue(jsonResponse(200, SESSION));
    });

    it('returns the session', async () => {
      await expect(api.openSession(TOKEN)).resolves.toEqual({ ok: true, value: SESSION });
    });

    it('posts the token in the JSON body only', async () => {
      await api.openSession(TOKEN);

      const [url, init] = fetchMock.mock.calls[0];

      expect(url).toBe(`${BASE_URL}/payment-recoveries/session`);
      expect(String(url)).not.toContain(TOKEN);
      expect(init?.method).toBe('POST');
      expect(init?.headers).toEqual({ 'content-type': 'application/json' });
      expect(init?.body).toBe(JSON.stringify({ token: TOKEN }));
    });

    it('sends no referrer, no credentials and bypasses the cache', async () => {
      await api.openSession(TOKEN);

      expect(fetchMock.mock.calls[0][1]).toMatchObject({
        referrerPolicy: 'no-referrer',
        credentials: 'omit',
        cache: 'no-store',
      });
    });
  });

  describe('when the 200 body is malformed', () => {
    it('returns request_failed', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { ...SESSION, clientSecret: 7 }));

      await expect(api.openSession(TOKEN)).resolves.toEqual({ ok: false, status: 502, code: 'request_failed' });
    });
  });

  describe('when the backend answers an error', () => {
    it.each([
      [401, 'recovery_token_invalid'],
      [410, 'recovery_closed'],
      [409, 'payment_not_confirmable'],
      [502, 'stripe_unavailable'],
    ])('passes status %i and code through', async (status, code) => {
      fetchMock.mockResolvedValue(jsonResponse(status, { message: code }));

      await expect(api.openSession(TOKEN)).resolves.toEqual({ ok: false, status, code });
    });

    it('returns request_failed code for a non-JSON 429', async () => {
      fetchMock.mockResolvedValue(new Response('slow down', { status: 429 }));

      await expect(api.openSession(TOKEN)).resolves.toEqual({ ok: false, status: 429, code: 'request_failed' });
    });
  });

  describe('when the network rejects', () => {
    it('returns request_failed', async () => {
      fetchMock.mockRejectedValue(new TypeError('offline'));

      await expect(api.openSession(TOKEN)).resolves.toEqual({ ok: false, status: 502, code: 'request_failed' });
    });
  });
});

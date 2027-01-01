import { scrubSentryEvent } from './sentry-scrub.ts';

const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJl';

type LooseEvent = Record<string, any>;

function scrub(event: LooseEvent, hint?: { originalException?: unknown }): LooseEvent {
  return scrubSentryEvent(event, hint) as LooseEvent;
}

describe('scrubSentryEvent', () => {
  describe('when the event carries a request', () => {
    it('drops sensitive headers', () => {
      const result = scrub({
        request: {
          headers: {
            Authorization: 'Bearer abc',
            cookie: 'a=b',
            'Set-Cookie': 'a=b',
            'X-Api-Key': 'k',
            accept: 'text/html',
          },
        },
      });

      expect(result.request.headers).toEqual({ accept: 'text/html' });
    });

    it('drops cookies and body data', () => {
      const result = scrub({ request: { cookies: { refresh: 'x' }, data: { password: 'p' }, method: 'POST' } });

      expect(result.request).toEqual({ method: 'POST' });
    });

    it('redacts token query values in the url', () => {
      const result = scrub({ request: { url: 'https://web.test/reset-password?token=abc123&page=2' } });

      expect(result.request.url).toBe('https://web.test/reset-password?token=[redacted]&page=2');
    });

    it('redacts the token path segment of pay urls', () => {
      const result = scrub({ request: { url: 'https://web.test/pay/secretvalue?x=1' } });

      expect(result.request.url).toBe('https://web.test/pay/[token]?x=1');
    });

    it('redacts the query string field', () => {
      const result = scrub({ request: { query_string: 'code=abc&a=b' } });

      expect(result.request.query_string).toBe('code=[redacted]&a=b');
    });
  });

  describe('when the event carries a user', () => {
    it('drops the user entirely', () => {
      expect(scrub({ user: { id: '1', email: 'a@b.co' } })).not.toHaveProperty('user');
    });
  });

  describe('when strings embed sensitive values', () => {
    it('redacts emails', () => {
      expect(scrub({ message: 'failed for jane.doe+x@example.com now' }).message).toBe('failed for [email] now');
    });

    it('redacts bearer tokens', () => {
      expect(scrub({ message: 'sent Bearer abc.def-123 ok' }).message).toBe('sent [token] ok');
    });

    it('redacts jwts', () => {
      expect(scrub({ message: `jwt ${JWT} end` }).message).toBe('jwt [token] end');
    });

    it.each([
      'pi_3Abc123Def456',
      'cus_XyZ9abcdefgh',
      'acct_1A2b3c4d5e6f',
      'whsec_abcdefghij1234',
      'sk_live_abcdefghij1234',
      'evt_1234567890',
    ])('redacts stripe id %s', (id) => {
      expect(scrub({ message: `id ${id} bad` }).message).toBe('id [stripe_id] bad');
    });

    it.each(['spi_nner', 'topic_x', 'in_progress', 're_render', 'ch_x'])('leaves %s alone', (word) => {
      expect(scrub({ message: `word ${word} ok` }).message).toBe(`word ${word} ok`);
    });
  });

  describe('when nested structures hold sensitive data', () => {
    it('scrubs exception values', () => {
      const result = scrub({ exception: { values: [{ type: 'Error', value: 'boom a@b.co' }] } });

      expect(result.exception.values[0].value).toBe('boom [email]');
    });

    it('scrubs breadcrumb messages, data and navigation urls', () => {
      const result = scrub({
        breadcrumbs: [
          {
            message: 'pi_1234567890 paid',
            data: { url: '/verify-email?token=zzz', to: '/reset-password?token=yyy', from: '/pay/abc' },
          },
        ],
      });

      expect(result.breadcrumbs[0]).toEqual({
        message: '[stripe_id] paid',
        data: {
          url: '/verify-email?token=[redacted]',
          to: '/reset-password?token=[redacted]',
          from: '/pay/[token]',
        },
      });
    });

    it('scrubs extra and contexts recursively', () => {
      const result = scrub({ extra: { deep: { list: ['cus_1234567890'] } }, contexts: { app: { note: 'x@y.io' } } });

      expect(result.extra.deep.list).toEqual(['[stripe_id]']);
      expect(result.contexts.app.note).toBe('[email]');
    });

    it('fully redacts sensitive keys', () => {
      const result = scrub({
        extra: { accessToken: 'a', client_secret: 'b', Password: 'c', userEmail: 'd', ok: 'fine' },
      });

      expect(result.extra).toEqual({
        accessToken: '[redacted]',
        client_secret: '[redacted]',
        Password: '[redacted]',
        userEmail: '[redacted]',
        ok: 'fine',
      });
    });

    it('survives circular references', () => {
      const extra: LooseEvent = { name: 'loop' };
      extra.self = extra;

      expect(() => scrub({ extra })).not.toThrow();
    });
  });

  describe('when the event has a transaction name', () => {
    it('scrubs tokens in it', () => {
      expect(scrub({ transaction: 'GET /pay/abc123' }).transaction).toBe('GET /pay/[token]');
    });
  });

  describe('when the original exception is a 4xx http error', () => {
    it.each([400, 404, 499])('drops the event for status %i', (status) => {
      expect(scrub({ message: 'x' }, { originalException: { status, body: { message: 'nope' } } })).toBeNull();
    });
  });

  describe('when the original exception is a 5xx or unrelated', () => {
    it('keeps the event for a 500 http error', () => {
      expect(scrub({ message: 'x' }, { originalException: { status: 500, body: {} } })).not.toBeNull();
    });

    it('keeps the event for a plain error', () => {
      expect(scrub({ message: 'x' }, { originalException: new Error('boom') })).not.toBeNull();
    });

    it('keeps the event without a hint', () => {
      expect(scrub({ message: 'x' })).not.toBeNull();
    });
  });
});

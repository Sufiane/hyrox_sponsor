import { scrubSentryEvent } from './sentry-scrub';

type Loose = Record<string, any>;

function scrub(event: Loose): Loose {
  return scrubSentryEvent(event);
}

describe('scrubSentryEvent', () => {
  describe('when the event has request data', () => {
    let result: Loose;

    beforeEach(() => {
      result = scrub({
        request: {
          url: 'https://api.example.com/auth/login?token=abc123&page=2',
          method: 'POST',
          headers: {
            Authorization: 'Bearer abc',
            Cookie: 'session=1',
            'Set-Cookie': 'session=2',
            'X-Api-Key': 'key',
            'Stripe-Signature': 't=1,v1=abc',
            'content-type': 'application/json',
          },
          cookies: { session: 'abc' },
          data: { email: 'a@b.com', password: 'hunter2' },
          query_string: 'token=abc123&page=2&resetToken=zzz',
        },
      });
    });

    it('removes sensitive headers', () => {
      expect(Object.keys(result.request.headers)).toEqual(['content-type']);
    });

    it('keeps harmless headers', () => {
      expect(result.request.headers['content-type']).toBe('application/json');
    });

    it('drops cookies', () => {
      expect(result.request.cookies).toBeUndefined();
    });

    it('drops the body', () => {
      expect(result.request.data).toBeUndefined();
    });

    it('redacts token-like query string values', () => {
      expect(result.request.query_string).toBe('token=[redacted]&page=2&resetToken=[redacted]');
    });

    it('redacts token-like values in the url', () => {
      expect(result.request.url).toBe('https://api.example.com/auth/login?token=[redacted]&page=2');
    });

    it('keeps method', () => {
      expect(result.request.method).toBe('POST');
    });
  });

  describe('when the query string is an object', () => {
    it('redacts token-like values', () => {
      const result = scrub({ request: { query_string: { token: 'abc', page: '2' } } });

      expect(result.request.query_string).toEqual({ token: '[redacted]', page: '2' });
    });
  });

  describe('when the query string is an array of pairs', () => {
    it('redacts token-like values', () => {
      const result = scrub({
        request: {
          query_string: [
            ['secret', 'abc'],
            ['page', '2'],
          ],
        },
      });

      expect(result.request.query_string).toEqual([
        ['secret', '[redacted]'],
        ['page', '2'],
      ]);
    });
  });

  describe('when the event has a user', () => {
    it('drops it entirely', () => {
      const result = scrub({ user: { id: '1', email: 'a@b.com', ip_address: '1.2.3.4', username: 'bob' } });

      expect(result.user).toBeUndefined();
    });
  });

  describe('when strings contain an email address', () => {
    it('replaces it in the message', () => {
      const result = scrub({ message: 'failed for jane.doe+x@example.co.uk today' });

      expect(result.message).toBe('failed for [email] today');
    });

    it('replaces it in exception values', () => {
      const result = scrub({ exception: { values: [{ type: 'Error', value: 'bad user a@b.com' }] } });

      expect(result.exception.values[0].value).toBe('bad user [email]');
    });

    it('replaces it in breadcrumb messages', () => {
      const result = scrub({ breadcrumbs: [{ message: 'mail to a@b.com' }] });

      expect(result.breadcrumbs[0].message).toBe('mail to [email]');
    });
  });

  describe('when strings contain tokens', () => {
    it('replaces bearer tokens', () => {
      const result = scrub({ message: 'header Bearer abc.def-ghi failed' });

      expect(result.message).toBe('header [token] failed');
    });

    it('replaces jwts', () => {
      const result = scrub({ message: 'bad eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln value' });

      expect(result.message).toBe('bad [token] value');
    });
  });

  describe('when strings contain query tokens', () => {
    it('redacts token, code, reset and key values in breadcrumbs and messages', () => {
      const result = scrub({
        message: 'failed https://x.test/cb?code=abc&page=2#key=zzz',
        breadcrumbs: [{ message: 'GET /reset?reset=r1&token=t1&ok=1' }],
      });

      expect(result.message).toBe('failed https://x.test/cb?code=[redacted]&page=2#key=[redacted]');
      expect(result.breadcrumbs[0].message).toBe('GET /reset?reset=[redacted]&token=[redacted]&ok=1');
    });

    it('leaves similarly named parameters alone', () => {
      const result = scrub({ message: 'GET /x?keyword=1&barcode=2' });

      expect(result.message).toBe('GET /x?keyword=1&barcode=2');
    });
  });

  describe('when strings contain a payment link token', () => {
    it('replaces the path token', () => {
      const result = scrub({ transaction: 'GET /pay/abcDEF123-xyz', message: 'open /pay/abcDEF123-xyz?x=1' });

      expect(result.transaction).toBe('GET /pay/[token]');
      expect(result.message).toBe('open /pay/[token]?x=1');
    });
  });

  describe('when strings contain stripe ids', () => {
    it.each([
      'pi_3N0abcDEF123',
      'cus_Nabc123DEF456',
      'acct_1Abc23Def456',
      'evt_1Abc23Def456',
      'whsec_abc123DEF456ghi',
      'sk_live_abc123DEF456',
      'seti_1Abc23Def456',
    ])('replaces %s', (stripeId) => {
      const result = scrub({ message: `stripe ${stripeId} failed` });

      expect(result.message).toBe('stripe [stripe_id] failed');
    });

    it('leaves ordinary snake_case words alone', () => {
      const result = scrub({ message: 'search_results and athlete_not_found' });

      expect(result.message).toBe('search_results and athlete_not_found');
    });
  });

  describe('when extra, contexts and breadcrumb data are nested', () => {
    let result: Loose;

    beforeEach(() => {
      result = scrub({
        extra: { authToken: 'x', nested: { list: [{ password: 'p', note: 'pi_3N0abcDEF123' }] } },
        contexts: { custom: { apiSecret: 's', email: 'a@b.com', ok: 'fine' } },
        breadcrumbs: [{ message: 'm', data: { Authorization: 'Bearer x', cookieJar: 'c', count: 2 } }],
      });
    });

    it('redacts sensitive keys in extra', () => {
      expect(result.extra.authToken).toBe('[redacted]');
      expect(result.extra.nested.list[0].password).toBe('[redacted]');
    });

    it('scrubs string values inside arrays', () => {
      expect(result.extra.nested.list[0].note).toBe('[stripe_id]');
    });

    it('redacts sensitive keys in contexts', () => {
      expect(result.contexts.custom).toEqual({ apiSecret: '[redacted]', email: '[redacted]', ok: 'fine' });
    });

    it('redacts sensitive keys in breadcrumb data', () => {
      expect(result.breadcrumbs[0].data).toEqual({ Authorization: '[redacted]', cookieJar: '[redacted]', count: 2 });
    });
  });

  describe('when the event has none of the sensitive parts', () => {
    it('returns an equal event', () => {
      const event = { level: 'error', tags: { route: '/bids' }, timestamp: 1_700_000_000 };

      expect(scrub(event)).toEqual(event);
    });
  });

  describe('when the input is reused', () => {
    it('does not mutate it', () => {
      const event = { message: 'a@b.com', user: { id: '1' } };

      scrub(event);

      expect(event).toEqual({ message: 'a@b.com', user: { id: '1' } });
    });
  });
});

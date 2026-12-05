import type { Mock } from 'vitest';
import { NotAuthenticatedError } from '../auth/auth-types.ts';
import { createProofApi } from './proof-api.ts';

describe('createProofApi', () => {
  let authedFetch: Mock<typeof fetch>;

  function api(): ReturnType<typeof createProofApi> {
    return createProofApi('http://api.test', authedFetch);
  }

  beforeEach(() => {
    authedFetch = vi.fn<typeof fetch>();
  });

  describe('listOwn', () => {
    it('gets the own proofs', async () => {
      authedFetch.mockResolvedValue(new Response(JSON.stringify({ items: [] })));

      const result = await api().listOwn();

      expect(authedFetch).toHaveBeenCalledWith('http://api.test/athlete/proofs', { method: 'GET' });
      expect(result).toEqual({ ok: true, value: { items: [] } });
    });
  });

  describe('requestUpload', () => {
    it('posts the declared type and size to the upload-url route', async () => {
      const ticket = { key: 'k', url: 'https://s3.test', fields: { a: 'b' }, expiresAt: '2026-12-05T12:00:00.000Z' };

      authedFetch.mockResolvedValue(new Response(JSON.stringify(ticket), { status: 201 }));

      const result = await api().requestUpload('a/1', { contentType: 'video/mp4', sizeBytes: 5 });
      const [url, init] = authedFetch.mock.calls[0];

      expect(url).toBe('http://api.test/athlete/auctions/a%2F1/proof/upload-url');
      expect(init?.method).toBe('POST');
      expect(new Headers(init?.headers).get('content-type')).toBe('application/json');
      expect(JSON.parse(init?.body as string)).toEqual({ contentType: 'video/mp4', sizeBytes: 5 });
      expect(result).toEqual({ ok: true, value: ticket });
    });

    describe('when the server rejects with a code', () => {
      it('returns the code and status', async () => {
        authedFetch.mockResolvedValue(
          new Response(JSON.stringify({ message: 'proof_deadline_passed' }), { status: 409 }),
        );

        expect(await api().requestUpload('a1', { contentType: 'image/png', sizeBytes: 5 })).toEqual({
          ok: false,
          status: 409,
          code: 'proof_deadline_passed',
        });
      });
    });
  });

  describe('confirm', () => {
    it('posts the key', async () => {
      authedFetch.mockResolvedValue(new Response(JSON.stringify({ status: 'PENDING', submittedAt: 'now' })));

      await api().confirm('a1', 'sponsorship-proofs/a1/x.jpg');

      const [url, init] = authedFetch.mock.calls[0];

      expect(url).toBe('http://api.test/athlete/auctions/a1/proof');
      expect(JSON.parse(init?.body as string)).toEqual({ key: 'sponsorship-proofs/a1/x.jpg' });
    });
  });

  describe('when the session is gone', () => {
    it('maps to not_authenticated', async () => {
      authedFetch.mockRejectedValue(new NotAuthenticatedError());

      expect(await api().listOwn()).toEqual({ ok: false, status: 401, code: 'not_authenticated' });
    });
  });
});

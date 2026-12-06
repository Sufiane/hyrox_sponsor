import type { Mock } from 'vitest';
import { NotAuthenticatedError } from '../auth/auth-types.ts';
import { createStaffProofApi } from './staff-proof-api.ts';

describe('createStaffProofApi', () => {
  let authedFetch: Mock<typeof fetch>;

  function api(): ReturnType<typeof createStaffProofApi> {
    return createStaffProofApi('http://api.test', authedFetch);
  }

  beforeEach(() => {
    authedFetch = vi.fn<typeof fetch>();
  });

  describe('listAwaitingReview', () => {
    it('gets the awaiting-review queue', async () => {
      const payload = { items: [], pendingTotal: 0 };

      authedFetch.mockResolvedValue(new Response(JSON.stringify(payload)));

      const result = await api().listAwaitingReview();

      expect(authedFetch).toHaveBeenCalledWith('http://api.test/staff/proofs/awaiting-review', {
        method: 'GET',
      });
      expect(result).toEqual({ ok: true, value: payload });
    });
  });

  describe('getMediaUrl', () => {
    it('gets the media url with the auction id encoded', async () => {
      const payload = {
        url: 'https://s3.test/presigned',
        expiresAt: '2026-12-06T12:00:00.000Z',
        mediaKey: 'sponsorship-proofs/a1/x.jpg',
        mediaKind: 'PHOTO',
        contentType: 'image/jpeg',
      };

      authedFetch.mockResolvedValue(new Response(JSON.stringify(payload)));

      const result = await api().getMediaUrl('a/1');

      expect(authedFetch).toHaveBeenCalledWith('http://api.test/staff/proofs/a%2F1/media-url', {
        method: 'GET',
      });
      expect(result).toEqual({ ok: true, value: payload });
    });
  });

  describe('approve', () => {
    it('posts the reviewed media key and resolves ok on 204', async () => {
      authedFetch.mockResolvedValue(new Response(null, { status: 204 }));

      const result = await api().approve('a1', 'sponsorship-proofs/a1/x.jpg');
      const [url, init] = authedFetch.mock.calls[0];

      expect(url).toBe('http://api.test/staff/proofs/a1/approve');
      expect(new Headers(init?.headers).get('content-type')).toBe('application/json');
      expect(JSON.parse(init?.body as string)).toEqual({ reviewedMediaKey: 'sponsorship-proofs/a1/x.jpg' });
      expect(result).toEqual({ ok: true, value: undefined });
    });

    it('encodes a slash in the auction id', async () => {
      authedFetch.mockResolvedValue(new Response(null, { status: 204 }));

      const result = await api().approve('a/1', 'sponsorship-proofs/a1/x.jpg');
      const [url] = authedFetch.mock.calls[0];

      expect(url).toBe('http://api.test/staff/proofs/a%2F1/approve');
      expect(result).toEqual({ ok: true, value: undefined });
    });

    describe('when the server rejects with a code', () => {
      it('returns the code and status', async () => {
        authedFetch.mockResolvedValue(
          new Response(JSON.stringify({ statusCode: 409, message: 'proof_media_changed', error: 'Conflict' }), {
            status: 409,
          }),
        );

        expect(await api().approve('a1', 'sponsorship-proofs/a1/x.jpg')).toEqual({
          ok: false,
          status: 409,
          code: 'proof_media_changed',
        });
      });
    });
  });

  describe('reject', () => {
    it('posts the reviewed media key and reason and resolves ok on 204', async () => {
      authedFetch.mockResolvedValue(new Response(null, { status: 204 }));

      const result = await api().reject('a/1', 'sponsorship-proofs/a1/x.jpg', 'Photo is blurry');
      const [url, init] = authedFetch.mock.calls[0];

      expect(url).toBe('http://api.test/staff/proofs/a%2F1/reject');
      expect(JSON.parse(init?.body as string)).toEqual({
        reviewedMediaKey: 'sponsorship-proofs/a1/x.jpg',
        reason: 'Photo is blurry',
      });
      expect(result).toEqual({ ok: true, value: undefined });
    });

    describe('when the reason is rejected', () => {
      it('returns the code and status', async () => {
        authedFetch.mockResolvedValue(
          new Response(
            JSON.stringify({ statusCode: 400, message: 'rejection_reason_required', error: 'Bad Request' }),
            {
              status: 400,
            },
          ),
        );

        expect(await api().reject('a1', 'sponsorship-proofs/a1/x.jpg', ' ')).toEqual({
          ok: false,
          status: 400,
          code: 'rejection_reason_required',
        });
      });
    });
  });

  describe('when the server returns a body error', () => {
    it('maps the message through errorCode', async () => {
      authedFetch.mockResolvedValue(
        new Response(JSON.stringify({ statusCode: 404, message: 'proof_not_found', error: 'Not Found' }), {
          status: 404,
        }),
      );

      expect(await api().getMediaUrl('a1')).toEqual({ ok: false, status: 404, code: 'proof_not_found' });
    });

    it('falls back to request_failed without a message', async () => {
      authedFetch.mockResolvedValue(new Response(JSON.stringify({ statusCode: 500 }), { status: 500 }));

      expect(await api().listAwaitingReview()).toEqual({ ok: false, status: 500, code: 'request_failed' });
    });
  });

  describe('when the session is gone', () => {
    it('maps to not_authenticated', async () => {
      authedFetch.mockRejectedValue(new NotAuthenticatedError());

      expect(await api().listAwaitingReview()).toEqual({ ok: false, status: 401, code: 'not_authenticated' });
      expect(await api().approve('a1', 'sponsorship-proofs/a1/x.jpg')).toEqual({
        ok: false,
        status: 401,
        code: 'not_authenticated',
      });
    });
  });

  describe('when the request fails to send', () => {
    it('maps to request_failed', async () => {
      authedFetch.mockRejectedValue(new TypeError('network'));

      expect(await api().listAwaitingReview()).toEqual({ ok: false, status: 502, code: 'request_failed' });
      expect(await api().reject('a1', 'sponsorship-proofs/a1/x.jpg', 'blurry')).toEqual({
        ok: false,
        status: 502,
        code: 'request_failed',
      });
    });
  });
});

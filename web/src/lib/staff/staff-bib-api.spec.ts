import type { Mock } from 'vitest';
import { NotAuthenticatedError } from '../auth/auth-types.ts';
import { createStaffBibApi } from './staff-bib-api.ts';

describe('createStaffBibApi', () => {
  let authedFetch: Mock<typeof fetch>;

  function api(): ReturnType<typeof createStaffBibApi> {
    return createStaffBibApi('http://api.test', authedFetch);
  }

  beforeEach(() => {
    authedFetch = vi.fn<typeof fetch>();
  });

  describe('listAwaitingReview', () => {
    it('gets the awaiting-review queue', async () => {
      const payload = { items: [], pendingTotal: 0 };

      authedFetch.mockResolvedValue(new Response(JSON.stringify(payload)));

      const result = await api().listAwaitingReview();

      expect(authedFetch).toHaveBeenCalledWith('http://api.test/staff/race-entries/awaiting-review', { method: 'GET' });
      expect(result).toEqual({ ok: true, value: payload });
    });
  });

  describe('getDocumentUrl', () => {
    it('gets the document url with the entry id encoded', async () => {
      const payload = { url: 'https://s3.test/x', expiresAt: '2026-12-06T12:00:00.000Z', documentKey: 'k' };

      authedFetch.mockResolvedValue(new Response(JSON.stringify(payload)));

      const result = await api().getDocumentUrl('e/1');

      expect(authedFetch).toHaveBeenCalledWith('http://api.test/staff/race-entries/e%2F1/verification-document-url', {
        method: 'GET',
      });
      expect(result).toEqual({ ok: true, value: payload });
    });
  });

  describe('approve', () => {
    it('posts the reviewed document key', async () => {
      authedFetch.mockResolvedValue(new Response(null, { status: 204 }));

      const result = await api().approve('e1', 'docs/e1.jpg');

      expect(authedFetch).toHaveBeenCalledWith('http://api.test/staff/race-entries/e1/verification/approve', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ reviewedDocumentKey: 'docs/e1.jpg' }),
      });
      expect(result).toEqual({ ok: true, value: undefined });
    });

    describe('when the server answers with an error code', () => {
      it('returns the code and status', async () => {
        authedFetch.mockResolvedValue(
          new Response(JSON.stringify({ message: 'verification_not_pending' }), { status: 409 }),
        );

        const result = await api().approve('e1', 'k');

        expect(result).toEqual({ ok: false, status: 409, code: 'verification_not_pending' });
      });
    });
  });

  describe('reject', () => {
    it('posts the reviewed document key and reason', async () => {
      authedFetch.mockResolvedValue(new Response(null, { status: 204 }));

      await api().reject('e1', 'docs/e1.jpg', 'Blurry');

      expect(authedFetch).toHaveBeenCalledWith('http://api.test/staff/race-entries/e1/verification/reject', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ reviewedDocumentKey: 'docs/e1.jpg', reason: 'Blurry' }),
      });
    });
  });

  describe('when the session is gone', () => {
    it('returns not_authenticated', async () => {
      authedFetch.mockRejectedValue(new NotAuthenticatedError());

      expect(await api().listAwaitingReview()).toEqual({ ok: false, status: 401, code: 'not_authenticated' });
    });
  });
});

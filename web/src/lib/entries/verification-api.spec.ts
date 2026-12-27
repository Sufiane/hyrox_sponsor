import { createVerificationApi } from './verification-api.ts';

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('verification api getVerification', () => {
  describe('when the server returns the status', () => {
    it('returns it and requests the entry path', async () => {
      const view = {
        verificationStatus: 'PENDING',
        bibNumber: null,
        hasDocument: false,
        rejectionReason: null,
        submittedAt: null,
        reviewedAt: null,
      };
      const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(view, 200));

      const result = await createVerificationApi('http://api', fetchImpl).getVerification('e 1');

      expect(result).toEqual({ ok: true, value: view });
      expect(fetchImpl).toHaveBeenCalledWith('http://api/race-entries/e%201/verification', { method: 'GET' });
    });
  });

  describe('when the entry is not found', () => {
    it('returns the error code', async () => {
      const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ message: 'race_entry_not_found' }, 404));

      const result = await createVerificationApi('http://api', fetchImpl).getVerification('e1');

      expect(result).toEqual({ ok: false, status: 404, code: 'race_entry_not_found' });
    });
  });
});

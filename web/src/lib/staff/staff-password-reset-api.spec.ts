import { StaffApiError } from './staff-auth-types.ts';
import { createStaffPasswordResetApi } from './staff-password-reset-api.ts';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('createStaffPasswordResetApi', () => {
  let fetchImpl: ReturnType<typeof vi.fn>;
  let api: ReturnType<typeof createStaffPasswordResetApi>;

  beforeEach(() => {
    fetchImpl = vi.fn();
    api = createStaffPasswordResetApi({ fetchImpl: fetchImpl as unknown as typeof fetch });
  });

  describe('request', () => {
    describe('when the BFF answers 202', () => {
      it('posts the email and returns the requested status', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ status: 'password_reset_requested' }, 202));

        await expect(api.request('s@b.co')).resolves.toEqual({ status: 'password_reset_requested' });
        expect(fetchImpl).toHaveBeenCalledWith('/staff/session/password-reset/request', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 's@b.co' }),
        });
      });
    });

    describe('when the BFF answers 429', () => {
      it('throws a StaffApiError with status and code', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ message: 'ThrottlerException' }, 429));

        await expect(api.request('s@b.co')).rejects.toMatchObject({ status: 429, code: 'ThrottlerException' });
      });
    });

    describe('when the network rejects', () => {
      it('throws StaffApiError(0, request_failed)', async () => {
        fetchImpl.mockRejectedValue(new TypeError('offline'));

        const error = await api.request('s@b.co').catch((caught: unknown) => caught);

        expect(error).toBeInstanceOf(StaffApiError);
        expect(error).toMatchObject({ status: 0, code: 'request_failed' });
      });
    });
  });

  describe('confirm', () => {
    describe('when the BFF answers 204', () => {
      it('posts token and new password and resolves undefined', async () => {
        fetchImpl.mockResolvedValue(new Response(null, { status: 204 }));

        await expect(api.confirm('raw-token', 'new-password-1')).resolves.toBeUndefined();
        expect(fetchImpl).toHaveBeenCalledWith('/staff/session/password-reset/confirm', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: 'raw-token', newPassword: 'new-password-1' }),
        });
      });
    });

    describe('when the BFF answers 400', () => {
      it('throws password_reset_token_invalid', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ message: 'password_reset_token_invalid' }, 400));

        await expect(api.confirm('stale', 'new-password-1')).rejects.toMatchObject({
          status: 400,
          code: 'password_reset_token_invalid',
        });
      });
    });
  });
});

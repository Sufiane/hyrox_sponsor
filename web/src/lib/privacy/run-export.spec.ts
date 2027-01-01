import { NotAuthenticatedError } from '../auth/auth-types.ts';
import { runExport } from './run-export.ts';

const mocks = vi.hoisted(() => ({ downloadJson: vi.fn() }));

vi.mock('./download-json.ts', () => ({ downloadJson: mocks.downloadJson }));

describe('runExport', () => {
  beforeEach(() => {
    mocks.downloadJson.mockReset().mockResolvedValue(undefined);
  });

  describe('when the response is ok', () => {
    it('downloads it and succeeds', async () => {
      const response = new Response('{}');

      const result = await runExport(() => Promise.resolve(response), 'x.json');

      expect(result).toEqual({ ok: true, value: undefined });
      expect(mocks.downloadJson).toHaveBeenCalledWith(response, 'x.json');
    });
  });

  describe('when the server returns 429', () => {
    it('returns status and the error code without downloading', async () => {
      const response = new Response(JSON.stringify({ message: 'too_many_requests' }), { status: 429 });

      const result = await runExport(() => Promise.resolve(response), 'x.json');

      expect(result).toEqual({ ok: false, status: 429, code: 'too_many_requests' });
      expect(mocks.downloadJson).not.toHaveBeenCalled();
    });
  });

  describe('when the session is gone', () => {
    it('reports 401', async () => {
      const result = await runExport(() => Promise.reject(new NotAuthenticatedError()), 'x.json');

      expect(result).toMatchObject({ ok: false, status: 401 });
    });
  });

  describe('when the network fails', () => {
    it('reports request_failed', async () => {
      const result = await runExport(() => Promise.reject(new Error('offline')), 'x.json');

      expect(result).toMatchObject({ ok: false, code: 'request_failed' });
    });
  });
});

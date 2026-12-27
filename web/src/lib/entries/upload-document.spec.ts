import { uploadDocument } from './upload-document.ts';

class FakeRequest {
  static queue: Array<{ status: number; body: unknown } | 'network'> = [];
  static instances: FakeRequest[] = [];

  upload: { onprogress: ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = {
    onprogress: null,
  };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  timeout = 0;
  aborted = false;
  static mode: 'normal' | 'hang' | 'timeout' = 'normal';

  abort(): void {
    this.aborted = true;
    this.onabort?.();
  }
  status = 0;
  responseText = '';
  headers: Record<string, string> = {};
  sent: FormData | null = null;
  method = '';
  url = '';

  open(method: string, url: string): void {
    this.method = method;
    this.url = url;
  }

  setRequestHeader(name: string, value: string): void {
    this.headers[name] = value;
  }

  send(body: FormData): void {
    this.sent = body;
    FakeRequest.instances.push(this);

    const next = FakeRequest.queue.shift();

    if (FakeRequest.mode === 'hang') {
      return;
    }

    if (FakeRequest.mode === 'timeout') {
      queueMicrotask(() => this.ontimeout?.());

      return;
    }

    queueMicrotask(() => {
      this.upload.onprogress?.({ lengthComputable: true, loaded: 50, total: 100 });

      if (next === 'network' || next == null) {
        this.onerror?.();

        return;
      }

      this.status = next.status;
      this.responseText = JSON.stringify(next.body);
      this.onload?.();
    });
  }
}

function fakeSession(tokens: Array<string | null>): Parameters<typeof uploadDocument>[0]['session'] {
  let index = 0;

  return {
    getAccessToken: () => tokens[Math.min(index, tokens.length - 1)],
    isExpiringSoon: () => false,
    refresh: vi.fn().mockImplementation(async () => {
      index += 1;

      return tokens[Math.min(index, tokens.length - 1)] != null;
    }),
  };
}

function options(session: ReturnType<typeof fakeSession>, onProgress = vi.fn()): Parameters<typeof uploadDocument>[0] {
  return {
    url: 'http://api/race-entries/e1/verification-document',
    file: new File(['abc'], 'bib.png', { type: 'image/png' }),
    bibNumber: 'B-7',
    session,
    onProgress,
    createRequest: () => new FakeRequest() as unknown as XMLHttpRequest,
  };
}

async function uploadHandle(config: Parameters<typeof uploadDocument>[0]): ReturnType<typeof uploadDocument>['result'] {
  return uploadDocument(config).result;
}

describe('uploadDocument', () => {
  beforeEach(() => {
    FakeRequest.queue = [];
    FakeRequest.instances = [];
    FakeRequest.mode = 'normal';
  });

  describe('when progress events fire', () => {
    it('reports the uploaded fraction and posts multipart with auth', async () => {
      const onProgress = vi.fn();
      const submittedAt = '2026-12-27T10:00:00.000Z';

      FakeRequest.queue.push({ status: 201, body: { raceEntryId: 'e1', verificationStatus: 'PENDING', submittedAt } });

      const result = await uploadHandle(options(fakeSession(['tok']), onProgress));
      const request = FakeRequest.instances[0];

      expect(onProgress).toHaveBeenCalledWith(0.5);
      expect(result).toEqual({ ok: true, value: { raceEntryId: 'e1', verificationStatus: 'PENDING', submittedAt } });
      expect(request.method).toBe('POST');
      expect(request.headers.Authorization).toBe('Bearer tok');
      expect(request.sent?.get('bibNumber')).toBe('B-7');
      expect((request.sent?.get('document') as File).name).toBe('bib.png');
    });
  });

  describe('when the server returns 401 once', () => {
    it('refreshes and retries with the new token', async () => {
      const session = fakeSession(['old', 'new']);

      FakeRequest.queue.push({ status: 401, body: { message: 'invalid_token' } });
      FakeRequest.queue.push({
        status: 201,
        body: { raceEntryId: 'e1', verificationStatus: 'PENDING', submittedAt: 'x' },
      });

      const result = await uploadHandle(options(session));

      expect(result.ok).toBe(true);
      expect(FakeRequest.instances).toHaveLength(2);
      expect(FakeRequest.instances[1].headers.Authorization).toBe('Bearer new');
    });
  });

  describe('when the server returns 401 twice', () => {
    it('gives up with a not authenticated failure', async () => {
      const session = fakeSession(['old', 'new']);

      FakeRequest.queue.push({ status: 401, body: {} }, { status: 401, body: { message: 'invalid_token' } });

      const result = await uploadHandle(options(session));

      expect(result).toEqual({ ok: false, status: 401, code: 'invalid_token' });
      expect(FakeRequest.instances).toHaveLength(2);
    });
  });

  describe('when no token can be obtained', () => {
    it('fails without sending', async () => {
      const result = await uploadHandle(options(fakeSession([null])));

      expect(result).toEqual({ ok: false, status: 401, code: 'not_authenticated' });
      expect(FakeRequest.instances).toHaveLength(0);
    });
  });

  describe('when the network fails', () => {
    it('returns a request failure', async () => {
      FakeRequest.queue.push('network');

      expect(await uploadHandle(options(fakeSession(['tok'])))).toEqual({
        ok: false,
        status: 502,
        code: 'request_failed',
      });
    });
  });

  describe('when the server returns 400 with a code', () => {
    it('returns the code', async () => {
      FakeRequest.queue.push({ status: 400, body: { message: 'document_type_unsupported' } });

      expect(await uploadHandle(options(fakeSession(['tok'])))).toEqual({
        ok: false,
        status: 400,
        code: 'document_type_unsupported',
      });
    });
  });

  describe('when the success body is not JSON', () => {
    it('returns a request failure', async () => {
      const request = new FakeRequest();

      request.send = function send(): void {
        queueMicrotask(() => {
          this.status = 201;
          this.responseText = '<html>';
          this.onload?.();
        });
      };

      const result = await uploadHandle({
        ...options(fakeSession(['tok'])),
        createRequest: () => request as unknown as XMLHttpRequest,
      });

      expect(result).toEqual({ ok: false, status: 502, code: 'request_failed' });
    });
  });

  describe('when the request times out', () => {
    it('returns the timeout code and sets the request timeout', async () => {
      FakeRequest.mode = 'timeout';

      const result = await uploadHandle(options(fakeSession(['tok'])));

      expect(result).toEqual({ ok: false, status: 0, code: 'upload_timeout' });
      expect(FakeRequest.instances[0].timeout).toBe(120_000);
    });
  });

  describe('when the upload is cancelled', () => {
    it('aborts the request and returns the cancelled code', async () => {
      FakeRequest.mode = 'hang';

      const handle = uploadDocument(options(fakeSession(['tok'])));

      await vi.waitFor(() => expect(FakeRequest.instances).toHaveLength(1));
      handle.cancel();

      expect(await handle.result).toEqual({ ok: false, status: 0, code: 'upload_cancelled' });
      expect(FakeRequest.instances[0].aborted).toBe(true);
    });
  });

  describe('when the request is retried after a 401', () => {
    it('never reports progress going backwards', async () => {
      const onProgress = vi.fn();

      FakeRequest.queue.push({ status: 401, body: {} });
      FakeRequest.queue.push({
        status: 201,
        body: { raceEntryId: 'e1', verificationStatus: 'PENDING', submittedAt: 'x' },
      });

      await uploadHandle(options(fakeSession(['old', 'new']), onProgress));

      expect(onProgress).toHaveBeenCalledTimes(1);
    });
  });
});

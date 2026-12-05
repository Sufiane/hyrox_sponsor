import { uploadDirect } from './direct-upload.ts';
import type { UploadTicket } from './proof-types.ts';

const TICKET: UploadTicket = {
  key: 'sponsorship-proofs/a1/x.mp4',
  url: 'https://bucket.test',
  fields: { key: 'sponsorship-proofs/a1/x.mp4', policy: 'p' },
  expiresAt: '2026-12-05T12:15:00.000Z',
};

class FakeXhr {
  static last: FakeXhr;
  method = '';
  url = '';
  body: FormData | null = null;
  status = 0;
  upload: { onprogress: ((event: ProgressEvent) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  ontimeout: (() => void) | null = null;

  constructor() {
    FakeXhr.last = this;
  }

  open(method: string, url: string): void {
    this.method = method;
    this.url = url;
  }

  send(body: FormData): void {
    this.body = body;
  }
}

describe('uploadDirect', () => {
  const file = new File(['video'], 'clip.mp4', { type: 'video/mp4' });

  beforeEach(() => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('posts form fields first and the file last', async () => {
    const done = uploadDirect(TICKET, file, vi.fn());
    const xhr = FakeXhr.last;

    xhr.status = 204;
    xhr.onload?.();
    await done;

    expect(xhr.method).toBe('POST');
    expect(xhr.url).toBe('https://bucket.test');

    const entries = [...(xhr.body as FormData).entries()];

    expect(entries.map(([name]) => name)).toEqual(['key', 'policy', 'file']);
    expect(entries[2][1]).toBeInstanceOf(File);
  });

  describe('when progress events fire', () => {
    it('reports a fraction', async () => {
      const onProgress = vi.fn();
      const done = uploadDirect(TICKET, file, onProgress);
      const xhr = FakeXhr.last;

      xhr.upload.onprogress?.({ lengthComputable: true, loaded: 25, total: 100 } as ProgressEvent);
      xhr.upload.onprogress?.({ lengthComputable: false, loaded: 1, total: 0 } as ProgressEvent);
      xhr.status = 201;
      xhr.onload?.();
      await done;

      expect(onProgress).toHaveBeenCalledTimes(1);
      expect(onProgress).toHaveBeenCalledWith(0.25);
    });
  });

  describe('when the storage service answers non-2xx', () => {
    it('rejects with upload_failed', async () => {
      const done = uploadDirect(TICKET, file, vi.fn());

      FakeXhr.last.status = 403;
      FakeXhr.last.onload?.();

      await expect(done).rejects.toThrow('upload_failed');
    });
  });

  describe('when the network fails', () => {
    it('rejects with upload_failed', async () => {
      const done = uploadDirect(TICKET, file, vi.fn());

      FakeXhr.last.onerror?.();

      await expect(done).rejects.toThrow('upload_failed');
    });
  });
});

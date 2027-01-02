import { WebhookAlertSink } from './webhook-alert-sink.adapter';
import type { AlertMessage } from './alert-sink';

const url = 'https://hooks.example.com/services/SECRET';

function alert(overrides: Partial<AlertMessage> = {}): AlertMessage {
  return {
    kind: 'firing',
    severity: 'error',
    code: 'settlement_stuck',
    text: 'job_alert code=settlement_stuck',
    ...overrides,
  };
}

describe('WebhookAlertSink', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let sink: WebhookAlertSink;

  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal('fetch', fetchMock);
    sink = new WebhookAlertSink(url, 5_000);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('when sending succeeds', () => {
    it('posts a json body with a prefixed text', async () => {
      await sink.send(alert());

      const [calledUrl, init] = fetchMock.mock.calls[0] as [string, RequestInit];

      expect(calledUrl).toBe(url);
      expect(init.method).toBe('POST');
      expect(init.headers).toEqual({ 'content-type': 'application/json' });
      expect(init.signal).toBeInstanceOf(AbortSignal);
      expect(JSON.parse(init.body as string)).toEqual({
        text: ':rotating_light: [error] job_alert code=settlement_stuck',
      });
    });
  });

  describe.each([
    ['firing', 'warn', ':warning: [warn] x'],
    ['reminder', 'error', ':rotating_light: [error] reminder: x'],
    ['recovered', 'warn', ':white_check_mark: [recovered] x'],
  ] as const)('when kind is %s and severity %s', (kind, severity, expected) => {
    it('formats the text', async () => {
      await sink.send(alert({ kind, severity, text: 'x' }));

      const init = fetchMock.mock.calls[0][1] as RequestInit;

      expect(JSON.parse(init.body as string)).toEqual({ text: expected });
    });
  });

  describe('when the webhook answers non-2xx', () => {
    beforeEach(() => {
      fetchMock.mockResolvedValue({ ok: false, status: 500 });
    });

    it('rejects with the status only', async () => {
      await expect(sink.send(alert())).rejects.toThrow('alert_webhook_failed status=500');
    });
  });

  describe('when the request fails', () => {
    beforeEach(() => {
      fetchMock.mockRejectedValue(new Error(`connect ECONNREFUSED ${url}`));
    });

    it('rejects without leaking the url', async () => {
      const failure = await sink.send(alert()).catch((error: Error) => error);

      expect(failure).toBeInstanceOf(Error);
      expect((failure as Error).message).toBe('alert_webhook_failed error=Error');
      expect((failure as Error).message).not.toContain('SECRET');
    });
  });
});

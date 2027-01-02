import { Logger } from '@nestjs/common';
import { mock, type MockProxy } from 'vitest-mock-extended';
import type { AlertCandidate } from './alert-sink';
import { AlertSink } from './alert-sink';
import { AlertRouterService } from './alert-router.service';
import { WebhookAlertSink } from './webhook-alert-sink.adapter';

const MINUTE_MILLIS = 60_000;
const start = new Date('2026-12-20T10:00:00Z');

function at(minutes: number): Date {
  return new Date(start.getTime() + minutes * MINUTE_MILLIS);
}

function candidate(code: string, severity: 'error' | 'warn' = 'error'): AlertCandidate {
  return { code, severity, text: `text ${code}` };
}

describe('AlertRouterService', () => {
  function setConfig(minSeverity: 'warn' | 'error'): void {
    const values: Record<string, unknown> = { ALERT_MIN_SEVERITY: minSeverity, ALERT_COOLDOWN_MINUTES: 60 };

    config.get.mockImplementation((key: string) => values[key]);
  }

  let sink: MockProxy<AlertSink>;
  let config: { get: ReturnType<typeof vi.fn> };
  let warn: ReturnType<typeof vi.spyOn>;
  let router: AlertRouterService;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    sink = mock<AlertSink>();
    sink.send.mockResolvedValue(undefined);
    config = {
      get: vi.fn((key: string) =>
        key === 'ALERT_MIN_SEVERITY' ? 'warn' : key === 'ALERT_COOLDOWN_MINUTES' ? 60 : undefined,
      ),
    };
    router = new AlertRouterService(sink, config as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('reconcile', () => {
    describe('when a code is new', () => {
      it('sends firing', async () => {
        await router.reconcile([candidate('a')], at(0));

        expect(sink.send).toHaveBeenCalledTimes(1);
        expect(sink.send).toHaveBeenCalledWith({ kind: 'firing', severity: 'error', code: 'a', text: 'text a' });
      });
    });

    describe('when a code is still active within the cooldown', () => {
      beforeEach(async () => {
        await router.reconcile([candidate('a')], at(0));
        sink.send.mockClear();
      });

      it('stays silent', async () => {
        await router.reconcile([candidate('a')], at(59));

        expect(sink.send).not.toHaveBeenCalled();
      });
    });

    describe('when a code is still active past the cooldown', () => {
      beforeEach(async () => {
        await router.reconcile([candidate('a')], at(0));
        sink.send.mockClear();
      });

      it('sends a reminder', async () => {
        await router.reconcile([candidate('a')], at(60));

        expect(sink.send).toHaveBeenCalledWith(expect.objectContaining({ kind: 'reminder', code: 'a' }));
      });

      it('restarts the cooldown', async () => {
        await router.reconcile([candidate('a')], at(60));
        sink.send.mockClear();
        await router.reconcile([candidate('a')], at(90));

        expect(sink.send).not.toHaveBeenCalled();
      });
    });

    describe('when a code disappears', () => {
      beforeEach(async () => {
        await router.reconcile([candidate('a'), candidate('b')], at(0));
        sink.send.mockClear();
      });

      it('sends recovered for that code only', async () => {
        await router.reconcile([candidate('b')], at(5));

        expect(sink.send).toHaveBeenCalledTimes(1);
        expect(sink.send).toHaveBeenCalledWith(expect.objectContaining({ kind: 'recovered', code: 'a' }));
      });

      it('fires again when it returns', async () => {
        await router.reconcile([candidate('b')], at(5));
        sink.send.mockClear();
        await router.reconcile([candidate('a'), candidate('b')], at(10));

        expect(sink.send).toHaveBeenCalledWith(expect.objectContaining({ kind: 'firing', code: 'a' }));
      });
    });

    describe('when the minimum severity is error', () => {
      beforeEach(() => {
        setConfig('error');
      });

      it('ignores warn candidates entirely', async () => {
        await router.reconcile([candidate('w', 'warn')], at(0));
        await router.reconcile([], at(1));

        expect(sink.send).not.toHaveBeenCalled();
      });

      it('still sends error candidates', async () => {
        await router.reconcile([candidate('e', 'error')], at(0));

        expect(sink.send).toHaveBeenCalledTimes(1);
      });
    });

    describe('when the sink rejects a firing', () => {
      beforeEach(() => {
        sink.send.mockRejectedValueOnce(new Error('boom'));
      });

      it('does not throw and logs a warning', async () => {
        await expect(router.reconcile([candidate('a')], at(0))).resolves.toBeUndefined();

        expect(warn).toHaveBeenCalledWith(expect.stringContaining('alert_send_failed'));
      });

      it('retries firing on the next run', async () => {
        await router.reconcile([candidate('a')], at(0));
        await router.reconcile([candidate('a')], at(5));

        expect(sink.send).toHaveBeenCalledTimes(2);
        expect(sink.send).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'firing' }));
      });
    });

    describe('when a delivery fails mid-run', () => {
      it('stops sending the rest of the run', async () => {
        sink.send.mockRejectedValue(new Error('boom'));

        await router.reconcile([candidate('a'), candidate('b'), candidate('c')], at(0));

        expect(sink.send).toHaveBeenCalledTimes(1);
      });
    });

    describe('when the sink rejects a recovery', () => {
      beforeEach(async () => {
        await router.reconcile([candidate('a')], at(0));
        sink.send.mockRejectedValueOnce(new Error('boom'));
      });

      it('retries the recovery on the next run', async () => {
        await router.reconcile([], at(5));
        await router.reconcile([], at(10));

        expect(sink.send).toHaveBeenCalledTimes(3);
        expect(sink.send).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'recovered' }));
      });
    });
  });

  describe('raise', () => {
    describe('when other codes are active', () => {
      beforeEach(async () => {
        await router.reconcile([candidate('a')], at(0));
        sink.send.mockClear();
      });

      it('does not recover them', async () => {
        await router.raise(candidate('probe'), at(5));

        expect(sink.send).toHaveBeenCalledTimes(1);
        expect(sink.send).toHaveBeenCalledWith(expect.objectContaining({ kind: 'firing', code: 'probe' }));
      });
    });

    describe('when raised again within the cooldown', () => {
      it('stays silent', async () => {
        await router.raise(candidate('probe'), at(0));
        sink.send.mockClear();
        await router.raise(candidate('probe'), at(5));

        expect(sink.send).not.toHaveBeenCalled();
      });
    });

    describe('when the raised code is later absent from a reconcile', () => {
      it('recovers it', async () => {
        await router.raise(candidate('probe'), at(0));
        sink.send.mockClear();
        await router.reconcile([], at(5));

        expect(sink.send).toHaveBeenCalledWith(expect.objectContaining({ kind: 'recovered', code: 'probe' }));
      });
    });
  });

  describe('notify', () => {
    it('sends firing every time without state', async () => {
      await router.notify(candidate('dispute'));
      await router.notify(candidate('dispute'));

      expect(sink.send).toHaveBeenCalledTimes(2);
      expect(sink.send).toHaveBeenCalledWith({
        kind: 'firing',
        severity: 'error',
        code: 'dispute',
        text: 'text dispute',
      });
    });

    describe('when the sink rejects', () => {
      it('does not throw', async () => {
        sink.send.mockRejectedValue(new Error('boom'));

        await expect(router.notify(candidate('dispute'))).resolves.toBeUndefined();
      });
    });

    describe('when the candidate is below the minimum severity', () => {
      it('still sends it', async () => {
        setConfig('error');

        await router.notify(candidate('dispute', 'warn'));

        expect(sink.send).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe('with the real webhook sink', () => {
    let fetchMock: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 500 });
      vi.stubGlobal('fetch', fetchMock);
      router = new AlertRouterService(new WebhookAlertSink('https://hooks.example.com/SECRET', 5_000), config as never);
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('retries a failed firing on the next reconcile', async () => {
      await router.reconcile([candidate('a')], at(0));
      fetchMock.mockResolvedValue({ ok: true, status: 200 });
      await router.reconcile([candidate('a')], at(5));

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('alert_send_failed'));
      expect(warn.mock.calls.flat().join(' ')).not.toContain('SECRET');
    });

    it('retries a failed recovered on the next reconcile', async () => {
      fetchMock.mockResolvedValue({ ok: true, status: 200 });
      await router.reconcile([candidate('a')], at(0));
      fetchMock.mockResolvedValue({ ok: false, status: 500 });
      await router.reconcile([], at(5));
      fetchMock.mockResolvedValue({ ok: true, status: 200 });
      await router.reconcile([], at(10));

      expect(fetchMock).toHaveBeenCalledTimes(3);
    });
  });
});

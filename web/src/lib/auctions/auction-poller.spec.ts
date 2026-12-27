import type { PublicAuctionDetailJson, PublicAuctionStatus } from '@hyrox-sponsor/shared/public-auction';
import type { ApiResult } from '../results/api-result.ts';
import { detailFixture } from './auction-fixtures.ts';
import { createAuctionPoller } from './auction-poller.ts';
import type { AuctionPoller, AuctionPollerOptions } from './auction-poller.ts';

function ok(overrides: Partial<PublicAuctionDetailJson> = {}): ApiResult<PublicAuctionDetailJson> {
  return { ok: true, value: detailFixture(overrides) };
}

function fail(status: number): ApiResult<PublicAuctionDetailJson> {
  return { ok: false, status, code: 'request_failed' };
}

describe('createAuctionPoller', () => {
  let get: ReturnType<typeof vi.fn<() => Promise<ApiResult<PublicAuctionDetailJson>>>>;
  let onUpdate: ReturnType<typeof vi.fn<AuctionPollerOptions['onUpdate']>>;
  let onError: ReturnType<typeof vi.fn<AuctionPollerOptions['onError']>>;
  let status: PublicAuctionStatus;
  let closing: boolean;
  let hidden: boolean;
  let poller: AuctionPoller;

  async function advance(ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2999-01-01T12:00:00.000Z'));
    get = vi
      .fn<() => Promise<ApiResult<PublicAuctionDetailJson>>>()
      .mockImplementation(async () => ok({ serverNow: new Date(Date.now()).toISOString() }));
    onUpdate = vi.fn<AuctionPollerOptions['onUpdate']>();
    onError = vi.fn<AuctionPollerOptions['onError']>();
    status = 'OPEN';
    closing = false;
    hidden = false;
    poller = createAuctionPoller({
      get,
      onUpdate,
      onError,
      getStatus: () => status,
      isClosing: () => closing,
      now: () => Date.now(),
      setTimer: (callback, ms) => setTimeout(callback, ms),
      clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
      isHidden: () => hidden,
    });
  });

  afterEach(() => {
    poller.stop();
    vi.useRealTimers();
  });

  describe('when started while the auction is open', () => {
    it('fetches immediately and then every 5 seconds', async () => {
      poller.start();
      await advance(0);

      expect(get).toHaveBeenCalledTimes(1);

      await advance(4999);

      expect(get).toHaveBeenCalledTimes(1);

      await advance(1);

      expect(get).toHaveBeenCalledTimes(2);
    });

    it('reports each update with the round trip', async () => {
      get.mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 200));

        return ok({ serverNow: new Date(Date.now()).toISOString() });
      });
      poller.start();
      await advance(200);

      expect(onUpdate).toHaveBeenCalledTimes(1);
      expect(onUpdate.mock.calls[0]?.[1]).toEqual({ receivedAtMs: Date.now(), roundTripMs: 200 });
    });
  });

  describe('when the auction is scheduled', () => {
    it('polls every 15 seconds', async () => {
      status = 'SCHEDULED';
      poller.start();
      await advance(0);
      await advance(14_999);

      expect(get).toHaveBeenCalledTimes(1);

      await advance(1);

      expect(get).toHaveBeenCalledTimes(2);
    });
  });

  describe('when the response reports CLOSED', () => {
    it('stops polling after that fetch', async () => {
      get.mockResolvedValue(ok({ status: 'CLOSED' }));
      poller.start();
      await advance(60_000);

      expect(get).toHaveBeenCalledTimes(1);
    });
  });

  describe('when the auction is closing', () => {
    beforeEach(() => {
      closing = true;
    });

    it('polls every 2 seconds', async () => {
      poller.start();
      await advance(0);
      await advance(2000);

      expect(get).toHaveBeenCalledTimes(2);
    });

    it('falls back to the normal interval after 30 seconds', async () => {
      poller.start();
      await advance(0);
      await advance(30_000);

      const callsAtCap = get.mock.calls.length;

      await advance(2000);

      expect(get.mock.calls.length).toBe(callsAtCap);

      await advance(3000);

      expect(get.mock.calls.length).toBe(callsAtCap + 1);
    });
  });

  describe('when the tab is hidden', () => {
    it('stops fetching until visible again', async () => {
      poller.start();
      await advance(0);
      hidden = true;
      await advance(60_000);

      expect(get).toHaveBeenCalledTimes(1);
    });

    it('fetches immediately on resume', async () => {
      poller.start();
      await advance(0);
      hidden = true;
      await advance(60_000);
      hidden = false;
      poller.onVisibilityOrOnline();
      await advance(0);

      expect(get).toHaveBeenCalledTimes(2);
    });
  });

  describe('when a response is older than the last applied', () => {
    it('discards it', async () => {
      get.mockResolvedValueOnce(ok({ serverNow: '2999-01-01T12:00:10.000Z' }));
      get.mockResolvedValueOnce(ok({ serverNow: '2999-01-01T12:00:05.000Z' }));
      poller.start();
      await advance(0);
      await advance(5000);

      expect(get).toHaveBeenCalledTimes(2);
      expect(onUpdate).toHaveBeenCalledTimes(1);
    });
  });

  describe('when a request fails', () => {
    beforeEach(() => {
      get.mockResolvedValue(fail(502));
    });

    it('reports the error and backs off 5, 10 then 30 seconds', async () => {
      poller.start();
      await advance(0);

      expect(onError).toHaveBeenCalledWith({ status: 502, code: 'request_failed' });

      await advance(5000);

      expect(get).toHaveBeenCalledTimes(2);

      await advance(9999);

      expect(get).toHaveBeenCalledTimes(2);

      await advance(1);

      expect(get).toHaveBeenCalledTimes(3);

      await advance(29_999);

      expect(get).toHaveBeenCalledTimes(3);

      await advance(1);

      expect(get).toHaveBeenCalledTimes(4);
    });

    it('returns to the normal interval after a success', async () => {
      poller.start();
      await advance(0);
      get.mockImplementation(async () => ok({ serverNow: new Date(Date.now()).toISOString() }));
      await advance(5000);
      await advance(5000);

      expect(get).toHaveBeenCalledTimes(3);
    });
  });

  describe('when the api answers 429', () => {
    it('backs off 30 seconds', async () => {
      get.mockResolvedValue(fail(429));
      poller.start();
      await advance(0);
      await advance(29_999);

      expect(get).toHaveBeenCalledTimes(1);

      await advance(1);

      expect(get).toHaveBeenCalledTimes(2);
    });
  });

  describe('when the api answers 404', () => {
    it('reports it and stops', async () => {
      get.mockResolvedValue(fail(404));
      poller.start();
      await advance(60_000);

      expect(onError).toHaveBeenCalledWith({ status: 404, code: 'request_failed' });
      expect(get).toHaveBeenCalledTimes(1);
    });
  });

  describe('when a request is still in flight', () => {
    it('does not start another', async () => {
      get.mockImplementation(() => new Promise(() => undefined));
      poller.start();
      await poller.pollNow();
      await advance(30_000);

      expect(get).toHaveBeenCalledTimes(1);
    });
  });

  describe('when pollNow is called while a request is in flight', () => {
    it('queues exactly one follow-up fetch after it settles', async () => {
      let release: () => void = () => undefined;

      get.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = (): void => resolve(ok({ serverNow: new Date(Date.now()).toISOString() }));
          }),
      );
      poller.start();
      void poller.pollNow();
      void poller.pollNow();

      expect(get).toHaveBeenCalledTimes(1);

      release();
      await advance(0);

      expect(get).toHaveBeenCalledTimes(2);
    });
  });

  describe('when stopped', () => {
    it('cancels the schedule', async () => {
      poller.start();
      await advance(0);
      poller.stop();
      await advance(60_000);

      expect(get).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('drops a response that arrives afterwards', async () => {
      get.mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));

        return ok();
      });
      poller.start();
      poller.stop();
      await advance(1000);

      expect(onUpdate).not.toHaveBeenCalled();
    });
  });
});

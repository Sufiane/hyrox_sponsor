import type { PublicAuctionDetailJson, PublicAuctionStatus } from '@hyrox-sponsor/shared/public-auction';
import type { ApiResult } from '../results/api-result.ts';

export interface AuctionPollerOptions {
  get: () => Promise<ApiResult<PublicAuctionDetailJson>>;
  onUpdate: (detail: PublicAuctionDetailJson, meta: { receivedAtMs: number; roundTripMs: number }) => void;
  onError: (failure: { status: number; code: string }) => void;
  getStatus: () => PublicAuctionStatus;
  isClosing: () => boolean;
  now: () => number;
  setTimer: (callback: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  isHidden: () => boolean;
}

export interface AuctionPoller {
  start(): void;
  stop(): void;
  pollNow(): Promise<void>;
  onVisibilityOrOnline(): void;
}

const OPEN_INTERVAL_MS = 5000;
const SCHEDULED_INTERVAL_MS = 15_000;
const CLOSING_INTERVAL_MS = 2000;
const CLOSING_CAP_MS = 30_000;
const BACKOFF_MS: readonly number[] = [5000, 10_000, 30_000];
const RATE_LIMIT_BACKOFF_MS = 30_000;
const RATE_LIMITED = 429;
const NOT_FOUND = 404;

export function createAuctionPoller(options: AuctionPollerOptions): AuctionPoller {
  let handle: unknown = null;
  let inFlight = false;
  let stopped = false;
  let finished = false;
  let failures = 0;
  let rateLimited = false;
  let lastServerNowMs = Number.NEGATIVE_INFINITY;
  let closingSinceMs: number | null = null;

  function clearScheduled(): void {
    if (handle != null) {
      options.clearTimer(handle);
      handle = null;
    }
  }

  function closingDelay(): number | null {
    if (!options.isClosing()) {
      closingSinceMs = null;

      return null;
    }

    closingSinceMs ??= options.now();

    return options.now() - closingSinceMs < CLOSING_CAP_MS ? CLOSING_INTERVAL_MS : null;
  }

  function nextDelay(): number {
    if (failures > 0) {
      return rateLimited ? RATE_LIMIT_BACKOFF_MS : (BACKOFF_MS[Math.min(failures, BACKOFF_MS.length) - 1] ?? 0);
    }

    if (options.getStatus() === 'SCHEDULED') {
      return SCHEDULED_INTERVAL_MS;
    }

    return closingDelay() ?? OPEN_INTERVAL_MS;
  }

  function schedule(): void {
    clearScheduled();

    if (stopped || finished || options.isHidden()) {
      return;
    }

    handle = options.setTimer(() => {
      handle = null;

      if (!stopped && !options.isHidden()) {
        void pollNow();
      }
    }, nextDelay());
  }

  function applyFailure(status: number, code: string): void {
    if (status === NOT_FOUND) {
      finished = true;
      options.onError({ status, code });

      return;
    }

    failures += 1;
    rateLimited = status === RATE_LIMITED;
    options.onError({ status, code });
  }

  function applySuccess(detail: PublicAuctionDetailJson, startedAtMs: number): void {
    const serverNowMs = Date.parse(detail.serverNow);

    failures = 0;
    rateLimited = false;

    if (serverNowMs < lastServerNowMs) {
      return;
    }

    lastServerNowMs = serverNowMs;

    const receivedAtMs = options.now();

    options.onUpdate(detail, { receivedAtMs, roundTripMs: receivedAtMs - startedAtMs });

    if (detail.status === 'CLOSED') {
      finished = true;
    }
  }

  async function pollNow(): Promise<void> {
    if (inFlight || stopped) {
      return;
    }

    inFlight = true;
    clearScheduled();

    const startedAtMs = options.now();
    let result: ApiResult<PublicAuctionDetailJson>;

    try {
      result = await options.get();
    } catch {
      result = { ok: false, status: 502, code: 'request_failed' };
    }

    inFlight = false;

    if (stopped) {
      return;
    }

    if (result.ok) {
      applySuccess(result.value, startedAtMs);
    } else {
      applyFailure(result.status, result.code);
    }

    schedule();
  }

  return {
    start(): void {
      stopped = false;
      void pollNow();
    },

    stop(): void {
      stopped = true;
      clearScheduled();
    },

    pollNow,

    onVisibilityOrOnline(): void {
      if (stopped || finished || options.isHidden()) {
        return;
      }

      void pollNow();
    },
  };
}

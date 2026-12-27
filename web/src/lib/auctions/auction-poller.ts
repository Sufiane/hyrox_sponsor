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

class AuctionPollerImpl implements AuctionPoller {
  private handle: unknown = null;
  private inFlight = false;
  private queued = false;
  private stopped = false;
  private finished = false;
  private failures = 0;
  private rateLimited = false;
  private lastServerNowMs = Number.NEGATIVE_INFINITY;
  private closingSinceMs: number | null = null;

  constructor(private readonly options: AuctionPollerOptions) {}

  start(): void {
    this.stopped = false;
    void this.pollNow();
  }

  stop(): void {
    this.stopped = true;
    this.queued = false;
    this.clearScheduled();
  }

  onVisibilityOrOnline(): void {
    if (this.stopped || this.finished || this.options.isHidden()) {
      return;
    }

    void this.pollNow();
  }

  async pollNow(): Promise<void> {
    if (this.stopped) {
      return;
    }

    if (this.inFlight) {
      this.queued = true;

      return;
    }

    this.inFlight = true;
    this.clearScheduled();

    const startedAtMs = this.options.now();
    let result: ApiResult<PublicAuctionDetailJson>;

    try {
      result = await this.options.get();
    } catch {
      result = { ok: false, status: 502, code: 'request_failed' };
    }

    this.inFlight = false;

    if (this.stopped) {
      return;
    }

    if (result.ok) {
      this.applySuccess(result.value, startedAtMs);
    } else {
      this.applyFailure(result.status, result.code);
    }

    if (this.queued && !this.finished) {
      this.queued = false;
      await this.pollNow();

      return;
    }

    this.queued = false;
    this.schedule();
  }

  private clearScheduled(): void {
    if (this.handle != null) {
      this.options.clearTimer(this.handle);
      this.handle = null;
    }
  }

  private closingDelay(): number | null {
    if (!this.options.isClosing()) {
      this.closingSinceMs = null;

      return null;
    }

    this.closingSinceMs ??= this.options.now();

    return this.options.now() - this.closingSinceMs < CLOSING_CAP_MS ? CLOSING_INTERVAL_MS : null;
  }

  private nextDelay(): number {
    if (this.failures > 0) {
      return this.rateLimited
        ? RATE_LIMIT_BACKOFF_MS
        : (BACKOFF_MS[Math.min(this.failures, BACKOFF_MS.length) - 1] ?? 0);
    }

    if (this.options.getStatus() === 'SCHEDULED') {
      return SCHEDULED_INTERVAL_MS;
    }

    return this.closingDelay() ?? OPEN_INTERVAL_MS;
  }

  private schedule(): void {
    this.clearScheduled();

    if (this.stopped || this.finished || this.options.isHidden()) {
      return;
    }

    this.handle = this.options.setTimer(() => {
      this.handle = null;

      if (!this.stopped && !this.options.isHidden()) {
        void this.pollNow();
      }
    }, this.nextDelay());
  }

  private applyFailure(status: number, code: string): void {
    if (status === NOT_FOUND) {
      this.finished = true;
      this.options.onError({ status, code });

      return;
    }

    this.failures += 1;
    this.rateLimited = status === RATE_LIMITED;
    this.options.onError({ status, code });
  }

  private applySuccess(detail: PublicAuctionDetailJson, startedAtMs: number): void {
    const serverNowMs = Date.parse(detail.serverNow);

    this.failures = 0;
    this.rateLimited = false;

    if (serverNowMs < this.lastServerNowMs) {
      return;
    }

    this.lastServerNowMs = serverNowMs;

    const receivedAtMs = this.options.now();

    this.options.onUpdate(detail, { receivedAtMs, roundTripMs: receivedAtMs - startedAtMs });

    if (detail.status === 'CLOSED') {
      this.finished = true;
    }
  }
}

export function createAuctionPoller(options: AuctionPollerOptions): AuctionPoller {
  return new AuctionPollerImpl(options);
}

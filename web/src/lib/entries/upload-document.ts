import type { ApiResult } from '../results/api-result.ts';
import { REQUEST_FAILED } from '../results/api-result.ts';
import type { Session } from '../auth/session.svelte.ts';
import type { UploadedDocument } from './entry-types.ts';

export interface UploadDocumentOptions {
  url: string;
  file: File;
  bibNumber: string;
  session: Pick<Session, 'getAccessToken' | 'isExpiringSoon' | 'refresh'>;
  onProgress: (fraction: number) => void;
  createRequest?: () => XMLHttpRequest;
  timeoutMs?: number;
}

export interface UploadHandle {
  result: Promise<ApiResult<UploadedDocument>>;
  cancel: () => void;
}

const DEFAULT_TIMEOUT_MS = 120_000;

type SendOutcome = RawResponse | 'timeout' | null;

interface RawResponse {
  status: number;
  text: string;
}

function send(
  options: UploadDocumentOptions,
  token: string,
  report: (fraction: number) => void,
  track: (request: XMLHttpRequest) => void,
): Promise<SendOutcome> {
  return new Promise((resolve) => {
    const request = (options.createRequest ?? ((): XMLHttpRequest => new XMLHttpRequest()))();
    const body = new FormData();

    body.append('bibNumber', options.bibNumber);
    body.append('document', options.file);

    request.timeout = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    request.upload.onprogress = (event): void => {
      if (event.lengthComputable && event.total > 0) {
        report(event.loaded / event.total);
      }
    };
    request.onload = (): void => resolve({ status: request.status, text: request.responseText });
    request.onerror = (): void => resolve(null);
    request.onabort = (): void => resolve(null);
    request.ontimeout = (): void => resolve('timeout');

    request.open('POST', options.url);
    request.setRequestHeader('Authorization', `Bearer ${token}`);
    track(request);
    request.send(body);
  });
}

function parse<T>(raw: RawResponse): ApiResult<T> {
  let parsed: unknown = null;

  try {
    parsed = JSON.parse(raw.text);
  } catch {
    parsed = null;
  }

  if (raw.status >= 200 && raw.status < 300) {
    return parsed == null ? REQUEST_FAILED : { ok: true, value: parsed as T };
  }

  const message = (parsed as { message?: unknown } | null)?.message;

  return { ok: false, status: raw.status, code: typeof message === 'string' ? message : 'request_failed' };
}

async function currentToken(session: UploadDocumentOptions['session']): Promise<string | null> {
  if (session.getAccessToken() == null || session.isExpiringSoon()) {
    await session.refresh();
  }

  return session.getAccessToken();
}

const CANCELLED: ApiResult<never> = { ok: false, status: 0, code: 'upload_cancelled' };
const TIMED_OUT: ApiResult<never> = { ok: false, status: 0, code: 'upload_timeout' };

function settle(outcome: SendOutcome): ApiResult<UploadedDocument> {
  if (outcome === 'timeout') {
    return TIMED_OUT;
  }

  return outcome == null ? REQUEST_FAILED : parse(outcome);
}

export function uploadDocument(options: UploadDocumentOptions): UploadHandle {
  let cancelled = false;
  let active: XMLHttpRequest | null = null;
  let highest = 0;

  const report = (fraction: number): void => {
    if (fraction > highest) {
      highest = fraction;
      options.onProgress(fraction);
    }
  };
  const track = (request: XMLHttpRequest): void => {
    active = request;
  };

  async function run(): Promise<ApiResult<UploadedDocument>> {
    const token = await currentToken(options.session);

    if (token == null) {
      return { ok: false, status: 401, code: 'not_authenticated' };
    }

    if (cancelled) {
      return CANCELLED;
    }

    const first = await send(options, token, report, track);

    if (cancelled) {
      return CANCELLED;
    }

    if (first === 'timeout' || first == null || first.status !== 401) {
      return settle(first);
    }

    const refreshed = await options.session.refresh();
    const retryToken = options.session.getAccessToken();

    if (cancelled) {
      return CANCELLED;
    }

    if (!refreshed || retryToken == null) {
      return { ok: false, status: 401, code: 'not_authenticated' };
    }

    const second = await send(options, retryToken, report, track);

    return cancelled ? CANCELLED : settle(second);
  }

  return {
    result: run(),
    cancel: (): void => {
      cancelled = true;
      active?.abort();
    },
  };
}

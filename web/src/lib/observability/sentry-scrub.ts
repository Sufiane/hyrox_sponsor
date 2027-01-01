const REDACTED = '[redacted]';
const MAX_DEPTH = 12;
const SENSITIVE_KEY = /token|secret|password|authorization|cookie|email/i;
const DROPPED_HEADERS = new Set(['authorization', 'cookie', 'set-cookie', 'x-api-key']);

const STRING_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/Bearer\s+[\w.~+/=-]+/gi, '[token]'],
  [/eyJ[\w-]+\.[\w-]+\.[\w-]*/g, '[token]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]'],
  [
    /\b(?:pi|cus|acct|sub|seti|pm|ch|re|evt|in|po|tr|cs|src|card|ba|whsec|sk|pk|rk)_(?:(?:live|test)_)?[A-Za-z0-9]{10,}/g,
    '[stripe_id]',
  ],
  [/(^|[?&#])(token|code|reset|key)=[^&#\s]*/gi, `$1$2=${REDACTED}`],
  [/(\/pay\/)[^/?#\s]+/g, '$1[token]'],
];

export interface ScrubHint {
  originalException?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isClientHttpError(error: unknown): boolean {
  if (!isRecord(error)) {
    return false;
  }

  const { status } = error;

  return typeof status === 'number' && status >= 400 && status < 500;
}

function scrubString(value: string): string {
  let result = value;

  for (const [pattern, replacement] of STRING_RULES) {
    result = result.replace(pattern, replacement);
  }

  return result;
}

function scrubValue(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (typeof value === 'string') {
    return scrubString(value);
  }

  if (!isRecord(value)) {
    return value;
  }

  if (seen.has(value) || depth >= MAX_DEPTH) {
    return '[truncated]';
  }

  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => scrubValue(item, depth + 1, seen));
  }

  const result: Record<string, unknown> = {};

  for (const [key, child] of Object.entries(value)) {
    result[key] = SENSITIVE_KEY.test(key) ? REDACTED : scrubValue(child, depth + 1, seen);
  }

  return result;
}

function stripRequest(request: unknown): unknown {
  if (!isRecord(request)) {
    return request;
  }

  const { cookies: _cookies, data: _data, headers, ...rest } = request;

  if (!isRecord(headers)) {
    return rest;
  }

  const safeHeaders = Object.fromEntries(
    Object.entries(headers).filter(([name]) => !DROPPED_HEADERS.has(name.toLowerCase())),
  );

  return { ...rest, headers: safeHeaders };
}

export function scrubSentryEvent<T extends object>(event: T, hint?: ScrubHint): T | null {
  if (isClientHttpError(hint?.originalException)) {
    return null;
  }

  const { user: _user, ...rest } = event as T & { user?: unknown; request?: unknown };
  const stripped = 'request' in rest ? { ...rest, request: stripRequest(rest.request) } : rest;

  return scrubValue(stripped, 0, new WeakSet()) as T;
}

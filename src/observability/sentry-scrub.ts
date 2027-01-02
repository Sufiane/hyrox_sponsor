const REDACTED = '[redacted]';
const SENSITIVE_KEY = /token|secret|password|authorization|cookie|email/i;
const SENSITIVE_HEADERS: ReadonlySet<string> = new Set([
  'authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'stripe-signature',
]);
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const BEARER = /\bBearer\s+\S+/gi;
const JWT = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g;
const QUERY_TOKEN = /(^|[?&#])(token|code|reset|key)=[^&#\s]*/gi;
const PAY_LINK = /\/pay\/[^\s/?#]+/g;
const STRIPE_ID = /\b(?:pi|cus|acct|sub|seti|pm|ch|re|evt|in|po|tr|cs|src|card|ba|whsec|sk|pk|rk)_[A-Za-z0-9_]{10,}/g;

type Bag = Record<string, unknown>;

function isBag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function scrubString(value: string): string {
  return value
    .replace(BEARER, '[token]')
    .replace(JWT, '[token]')
    .replace(QUERY_TOKEN, '$1$2=[redacted]')
    .replace(PAY_LINK, '/pay/[token]')
    .replace(EMAIL, '[email]')
    .replace(STRIPE_ID, '[stripe_id]');
}

function scrubValue(value: unknown, key?: string): unknown {
  if (key !== undefined && SENSITIVE_KEY.test(key)) {
    return REDACTED;
  }

  if (typeof value === 'string') {
    return scrubString(value);
  }

  if (Array.isArray(value)) {
    return value.map((item) => scrubValue(item));
  }

  if (isBag(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([entryKey, entry]) => [entryKey, scrubValue(entry, entryKey)]),
    );
  }

  return value;
}

function scrubPair(pair: string): string {
  const separator = pair.indexOf('=');

  if (separator === -1) {
    return pair;
  }

  return SENSITIVE_KEY.test(pair.slice(0, separator)) ? `${pair.slice(0, separator)}=${REDACTED}` : pair;
}

function scrubQueryText(query: string): string {
  return query.split('&').map(scrubPair).join('&');
}

function scrubUrl(url: string): string {
  const queryStart = url.indexOf('?');

  if (queryStart === -1) {
    return url;
  }

  return `${url.slice(0, queryStart + 1)}${scrubQueryText(url.slice(queryStart + 1))}`;
}

function scrubQueryString(query: unknown): unknown {
  if (typeof query === 'string') {
    return scrubQueryText(query);
  }

  if (Array.isArray(query)) {
    return query.map((pair) =>
      Array.isArray(pair) && typeof pair[0] === 'string' && SENSITIVE_KEY.test(pair[0]) ? [pair[0], REDACTED] : pair,
    );
  }

  return query;
}

function scrubRequest(request: Bag): Bag {
  const { cookies: _cookies, data: _data, headers, url, query_string: queryString, ...rest } = request;
  const scrubbed: Bag = { ...(scrubValue(rest) as Bag) };

  if (isBag(headers)) {
    scrubbed.headers = scrubValue(
      Object.fromEntries(Object.entries(headers).filter(([name]) => !SENSITIVE_HEADERS.has(name.toLowerCase()))),
    );
  }

  if (typeof url === 'string') {
    scrubbed.url = scrubString(scrubUrl(url));
  }

  if (queryString !== undefined) {
    scrubbed.query_string = scrubValue(scrubQueryString(queryString));
  }

  return scrubbed;
}

export function scrubSentryEvent<T extends object>(event: T): T {
  const { user: _user, request, ...rest } = event as Bag;
  const scrubbed: Bag = { ...(scrubValue(rest) as Bag) };

  if (isBag(request)) {
    scrubbed.request = scrubRequest(request);
  }

  return scrubbed as T;
}

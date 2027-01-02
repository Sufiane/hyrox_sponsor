import { scrubSentryEvent } from './sentry-scrub.ts';

export interface SentryOptionsInput {
  dsn: string | undefined;
  environment?: string | undefined;
  fallbackEnvironment: string;
  release?: string | undefined;
  fallbackRelease?: string | undefined;
}

function firstNonBlank(...values: Array<string | undefined>): string | undefined {
  for (const value of values) {
    const trimmed = value?.trim();

    if (trimmed) {
      return trimmed;
    }
  }

  return undefined;
}

export interface SentryOptions {
  dsn: string;
  environment: string;
  release?: string;
  sendDefaultPii: false;
  tracesSampleRate: 0;
  beforeSend: typeof scrubSentryEvent;
  beforeSendTransaction: typeof scrubSentryEvent;
}

export function buildSentryOptions(input: SentryOptionsInput): SentryOptions | null {
  const dsn = input.dsn?.trim();

  if (!dsn) {
    return null;
  }

  const environment = firstNonBlank(input.environment, input.fallbackEnvironment) ?? 'production';
  const release = firstNonBlank(input.release, input.fallbackRelease);

  return {
    dsn,
    environment,
    ...(release ? { release } : {}),
    sendDefaultPii: false,
    tracesSampleRate: 0,
    beforeSend: scrubSentryEvent,
    beforeSendTransaction: scrubSentryEvent,
  };
}

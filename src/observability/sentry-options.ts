import { HttpException, HttpStatus } from '@nestjs/common';
import { DomainError } from '../common/domain-error';
import { statusForDomainError } from '../common/domain-error.filter';
import { scrubSentryEvent } from './sentry-scrub';

export type SentryEnv = Readonly<Record<string, string | undefined>>;

export type SentryOptions = {
  dsn: string;
  environment: string;
  release: string | undefined;
  sendDefaultPii: false;
  tracesSampleRate: 0;
  beforeSend: <T extends object>(event: T, hint: { originalException?: unknown }) => T | null;
};

function clientErrorStatus(exception: unknown): boolean {
  if (exception instanceof HttpException) {
    return exception.getStatus() < HttpStatus.INTERNAL_SERVER_ERROR;
  }

  if (exception instanceof DomainError) {
    return statusForDomainError(exception) < HttpStatus.INTERNAL_SERVER_ERROR;
  }

  return false;
}

export function dropClientErrors<T extends object>(event: T, hint: { originalException?: unknown }): T | null {
  return clientErrorStatus(hint.originalException) ? null : event;
}

function scrubAndFilter<T extends object>(event: T, hint: { originalException?: unknown }): T | null {
  const kept = dropClientErrors(event, hint);

  return kept === null ? null : scrubSentryEvent(kept);
}

function nonBlank(value: string | undefined): string | undefined {
  const trimmed = value?.trim();

  return trimmed === undefined || trimmed === '' ? undefined : trimmed;
}

export function buildSentryOptions(env: SentryEnv): SentryOptions | null {
  const dsn = env.SENTRY_DSN?.trim();

  if (dsn === undefined || dsn === '') {
    return null;
  }

  return {
    dsn,
    environment: nonBlank(env.SENTRY_ENVIRONMENT) ?? nonBlank(env.NODE_ENV) ?? 'development',
    release: nonBlank(env.SENTRY_RELEASE) ?? nonBlank(env.RAILWAY_GIT_COMMIT_SHA),
    sendDefaultPii: false,
    tracesSampleRate: 0,
    beforeSend: scrubAndFilter,
  };
}

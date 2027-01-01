import { Global, Module } from '@nestjs/common';
import { ErrorReporter } from './error-reporter';
import { SentryErrorReporter } from './sentry.adapter';

@Global()
@Module({
  providers: [{ provide: ErrorReporter, useClass: SentryErrorReporter }],
  exports: [ErrorReporter],
})
export class ObservabilityModule {}

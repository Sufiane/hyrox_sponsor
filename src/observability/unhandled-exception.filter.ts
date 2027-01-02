import { ArgumentsHost, Catch, HttpException, HttpStatus } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import type { Request } from 'express';
import { ErrorReporter } from './error-reporter';

function isReportable(exception: unknown): boolean {
  return !(exception instanceof HttpException) || exception.getStatus() >= HttpStatus.INTERNAL_SERVER_ERROR;
}

@Catch()
export class UnhandledExceptionFilter extends BaseExceptionFilter {
  constructor(private readonly errorReporter: ErrorReporter) {
    super();
  }

  catch(exception: unknown, host: ArgumentsHost): void {
    if (isReportable(exception)) {
      const route = host.switchToHttp().getRequest<Request | undefined>()?.route as { path?: string } | undefined;

      this.errorReporter.capture(exception, { route: route?.path });
    }

    super.catch(exception, host);
  }
}

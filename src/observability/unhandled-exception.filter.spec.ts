import { BadRequestException, Controller, Get, HttpException, Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { DomainErrorFilter } from '../common/domain-error.filter';
import { NotFoundError } from '../common/domain-error';
import { StripeUnavailableError } from '../common/stripe-errors';
import { ErrorReporter } from './error-reporter';
import { UnhandledExceptionFilter } from './unhandled-exception.filter';

@Controller()
class BoomController {
  @Get('plain')
  plain(): never {
    throw new Error('kaboom');
  }

  @Get('bad-request')
  badRequest(): never {
    throw new BadRequestException('nope');
  }

  @Get('unavailable')
  unavailable(): never {
    throw new HttpException('down', 503);
  }

  @Get('domain-404')
  domainNotFound(): never {
    throw new NotFoundError('athlete_not_found');
  }

  @Get('domain-502')
  domainBadGateway(): never {
    throw new StripeUnavailableError();
  }
}

@Module({ controllers: [BoomController] })
class BoomModule {}

async function startApp(capture: ReturnType<typeof vi.fn>): Promise<{ app: NestExpressApplication; baseUrl: string }> {
  const moduleRef = await Test.createTestingModule({
    imports: [BoomModule],
    providers: [
      { provide: ErrorReporter, useValue: { capture } },
      { provide: APP_FILTER, useClass: UnhandledExceptionFilter },
      { provide: APP_FILTER, useClass: DomainErrorFilter },
    ],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();

  app.useLogger(false);
  await app.listen(0);

  return { app, baseUrl: await app.getUrl() };
}

describe('UnhandledExceptionFilter', () => {
  let capture: ReturnType<typeof vi.fn>;
  let app: NestExpressApplication;
  let baseUrl: string;

  describe('when registered before the DomainErrorFilter', () => {
    beforeEach(async () => {
      capture = vi.fn();
      ({ app, baseUrl } = await startApp(capture));
    });

    afterEach(async () => {
      await app.close();
    });

    describe('and a plain error is thrown', () => {
      let response: Response;

      beforeEach(async () => {
        response = await fetch(`${baseUrl}/plain`);
      });

      it('responds with the default 500 body', async () => {
        expect(response.status).toBe(500);
        expect(await response.json()).toEqual({ statusCode: 500, message: 'Internal server error' });
      });

      it('reports the error with the route', () => {
        expect(capture).toHaveBeenCalledTimes(1);
        expect(capture.mock.calls[0][0]).toBeInstanceOf(Error);
        expect(capture.mock.calls[0][1]).toEqual({ route: '/plain' });
      });
    });

    describe('and a 4xx HttpException is thrown', () => {
      let response: Response;

      beforeEach(async () => {
        response = await fetch(`${baseUrl}/bad-request`);
      });

      it('keeps the default response', () => {
        expect(response.status).toBe(400);
      });

      it('does not report', () => {
        expect(capture).not.toHaveBeenCalled();
      });
    });

    describe('and a 5xx HttpException is thrown', () => {
      let response: Response;

      beforeEach(async () => {
        response = await fetch(`${baseUrl}/unavailable`);
      });

      it('keeps the default response', () => {
        expect(response.status).toBe(503);
      });

      it('reports once', () => {
        expect(capture).toHaveBeenCalledTimes(1);
      });
    });

    describe('and a DomainError mapped to 4xx is thrown', () => {
      let response: Response;

      beforeEach(async () => {
        response = await fetch(`${baseUrl}/domain-404`);
      });

      it('lets the DomainErrorFilter respond', async () => {
        expect(response.status).toBe(404);
        expect(await response.json()).toEqual({
          statusCode: 404,
          message: 'athlete_not_found',
          error: 'Not Found',
        });
      });

      it('does not report', () => {
        expect(capture).not.toHaveBeenCalled();
      });
    });

    describe('and a DomainError mapped to 5xx is thrown', () => {
      let response: Response;

      beforeEach(async () => {
        response = await fetch(`${baseUrl}/domain-502`);
      });

      it('lets the DomainErrorFilter respond', () => {
        expect(response.status).toBe(502);
      });

      it('reports exactly once', () => {
        expect(capture).toHaveBeenCalledTimes(1);
      });
    });
  });
});

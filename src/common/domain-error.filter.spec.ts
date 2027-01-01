import { Logger, type ArgumentsHost } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import {
  ConflictError,
  DomainError,
  ForbiddenError,
  GoneError,
  InvalidValueError,
  NotFoundError,
  PaymentRequiredError,
  UnauthorizedError,
} from './domain-error';
import {
  StripeIdempotencyConflictError,
  StripeMisconfiguredError,
  StripeRejectedError,
  StripeUnavailableError,
} from './stripe-errors';
import { ErrorReporter } from '../observability/error-reporter';
import { DomainErrorFilter } from './domain-error.filter';

class UnmappedError extends DomainError {}

describe('DomainErrorFilter', () => {
  let warn: MockInstance;
  let json: ReturnType<typeof vi.fn>;
  let status: ReturnType<typeof vi.fn>;
  let host: ArgumentsHost;
  let capture: ReturnType<typeof vi.fn>;
  let filter: DomainErrorFilter;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    json = vi.fn();
    status = vi.fn().mockReturnValue({ json });
    host = {
      switchToHttp: (): unknown => ({
        getResponse: (): unknown => ({ status }),
        getRequest: (): unknown => ({ route: { path: '/athletes/:id' } }),
      }),
    } as unknown as ArgumentsHost;
    capture = vi.fn();
    filter = new DomainErrorFilter({ capture } as unknown as ErrorReporter);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('when an InvalidValueError is caught', () => {
    beforeEach(() => {
      filter.catch(new InvalidValueError('email_invalid'), host);
    });

    it('responds 400', () => {
      expect(status).toHaveBeenCalledWith(400);
    });

    it('responds with the Nest HttpException body shape', () => {
      expect(json).toHaveBeenCalledWith({ statusCode: 400, message: 'email_invalid', error: 'Bad Request' });
    });

    it('does not report the exception', () => {
      expect(capture).not.toHaveBeenCalled();
    });

    it('logs a warning containing only the code', () => {
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain('email_invalid');
    });
  });

  describe('when a NotFoundError is caught', () => {
    beforeEach(() => {
      filter.catch(new NotFoundError('athlete_not_found'), host);
    });

    it('responds 404 with the Not Found body', () => {
      expect(status).toHaveBeenCalledWith(404);
      expect(json).toHaveBeenCalledWith({ statusCode: 404, message: 'athlete_not_found', error: 'Not Found' });
    });
  });

  describe('when an UnauthorizedError is caught', () => {
    beforeEach(() => {
      filter.catch(new UnauthorizedError('bidder_token_required'), host);
    });

    it('responds 401 with the Unauthorized body', () => {
      expect(status).toHaveBeenCalledWith(401);
      expect(json).toHaveBeenCalledWith({ statusCode: 401, message: 'bidder_token_required', error: 'Unauthorized' });
    });
  });

  describe('when a PaymentRequiredError is caught', () => {
    beforeEach(() => {
      filter.catch(new PaymentRequiredError('card_declined'), host);
    });

    it('responds 402 with the Payment Required body', () => {
      expect(status).toHaveBeenCalledWith(402);
      expect(json).toHaveBeenCalledWith({ statusCode: 402, message: 'card_declined', error: 'Payment Required' });
    });
  });

  describe('when a ForbiddenError is caught', () => {
    beforeEach(() => {
      filter.catch(new ForbiddenError('athlete_banned'), host);
    });

    it('responds 403 with the Forbidden body', () => {
      expect(status).toHaveBeenCalledWith(403);
      expect(json).toHaveBeenCalledWith({ statusCode: 403, message: 'athlete_banned', error: 'Forbidden' });
    });
  });

  describe('when a ConflictError is caught', () => {
    beforeEach(() => {
      filter.catch(new ConflictError('race_entry_date_conflict'), host);
    });

    it('responds 409 with the Conflict body', () => {
      expect(status).toHaveBeenCalledWith(409);
      expect(json).toHaveBeenCalledWith({ statusCode: 409, message: 'race_entry_date_conflict', error: 'Conflict' });
    });
  });

  describe('when a GoneError is caught', () => {
    beforeEach(() => {
      filter.catch(new GoneError('recovery_closed'), host);
    });

    it('responds 410 with the Gone body', () => {
      expect(status).toHaveBeenCalledWith(410);
      expect(json).toHaveBeenCalledWith({ statusCode: 410, message: 'recovery_closed', error: 'Gone' });
    });
  });

  describe('when a StripeUnavailableError is caught', () => {
    beforeEach(() => {
      filter.catch(new StripeUnavailableError(), host);
    });

    it('responds 502 with the Bad Gateway body', () => {
      expect(status).toHaveBeenCalledWith(502);
      expect(json).toHaveBeenCalledWith({ statusCode: 502, message: 'stripe_unavailable', error: 'Bad Gateway' });
    });

    it('reports the exception', () => {
      expect(capture).toHaveBeenCalledTimes(1);
      expect(capture.mock.calls[0][0]).toBeInstanceOf(StripeUnavailableError);
      expect(capture.mock.calls[0][1]).toEqual({ route: '/athletes/:id' });
    });
  });

  describe('when a StripeMisconfiguredError is caught', () => {
    beforeEach(() => {
      filter.catch(new StripeMisconfiguredError(), host);
    });

    it('responds 502 with the Bad Gateway body', () => {
      expect(status).toHaveBeenCalledWith(502);
      expect(json).toHaveBeenCalledWith({ statusCode: 502, message: 'stripe_misconfigured', error: 'Bad Gateway' });
    });

    it('reports the exception', () => {
      expect(capture).toHaveBeenCalledTimes(1);
    });
  });

  describe('when a StripeRejectedError is caught', () => {
    beforeEach(() => {
      filter.catch(new StripeRejectedError(), host);
    });

    it('responds 422 with the Unprocessable Entity body', () => {
      expect(status).toHaveBeenCalledWith(422);
      expect(json).toHaveBeenCalledWith({
        statusCode: 422,
        message: 'stripe_request_rejected',
        error: 'Unprocessable Entity',
      });
    });
  });

  describe('when a StripeIdempotencyConflictError is caught', () => {
    beforeEach(() => {
      filter.catch(new StripeIdempotencyConflictError(), host);
    });

    it('responds 422 with the Unprocessable Entity body', () => {
      expect(status).toHaveBeenCalledWith(422);
      expect(json).toHaveBeenCalledWith({
        statusCode: 422,
        message: 'stripe_idempotency_conflict',
        error: 'Unprocessable Entity',
      });
    });
  });

  describe('when an unmapped DomainError is caught', () => {
    beforeEach(() => {
      filter.catch(new UnmappedError('something_else'), host);
    });

    it('responds 500', () => {
      expect(status).toHaveBeenCalledWith(500);
    });

    it('responds with the internal server error body', () => {
      expect(json).toHaveBeenCalledWith({
        statusCode: 500,
        message: 'something_else',
        error: 'Internal Server Error',
      });
    });

    it('reports the exception', () => {
      expect(capture).toHaveBeenCalledTimes(1);
      expect(capture.mock.calls[0][0]).toBeInstanceOf(UnmappedError);
    });
  });
});

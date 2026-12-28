import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { lastValueFrom, of, throwError } from 'rxjs';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { StaffId } from '../common/ids';
import type { StaffAuditedOptions } from './staff-audited.decorator';
import { StaffAuditInterceptor } from './staff-audit.interceptor';
import type { StaffAuditService } from './staff-audit.service';

type FakeRequest = { staffId?: StaffId; params: Record<string, string>; body?: Record<string, unknown> };

describe('StaffAuditInterceptor', () => {
  const staffId = 'staff-1' as StaffId;
  const options: StaffAuditedOptions = {
    action: 'bib.reject',
    targetType: 'race_entry',
    targetParam: 'raceEntryId',
    bodyFields: ['reason'],
  };
  let service: DeepMockProxy<StaffAuditService>;
  let reflector: DeepMockProxy<Reflector>;
  let interceptor: StaffAuditInterceptor;
  let request: FakeRequest;
  let context: ExecutionContext;

  function handlerReturning(value: unknown): CallHandler {
    return { handle: () => of(value) };
  }

  beforeEach(() => {
    service = mockDeep<StaffAuditService>();
    reflector = mockDeep<Reflector>();
    interceptor = new StaffAuditInterceptor(reflector, service);
    request = {
      staffId,
      params: { raceEntryId: 'entry-1' },
      body: { reason: 'blurry', reviewedDocumentKey: 'secret' },
    };
    context = mockDeep<ExecutionContext>();
    vi.mocked(context.switchToHttp).mockReturnValue({ getRequest: () => request } as never);
    service.record.mockResolvedValue(undefined);
  });

  describe('when the route has no metadata', () => {
    it('passes through without recording', async () => {
      reflector.get.mockReturnValue(undefined);

      const result = await lastValueFrom(interceptor.intercept(context, handlerReturning('ok')));

      expect(result).toBe('ok');
      expect(service.record).not.toHaveBeenCalled();
    });
  });

  describe('when the route has metadata', () => {
    beforeEach(() => {
      reflector.get.mockReturnValue(options);
    });

    describe('when the handler succeeds', () => {
      it('records the staff id, action, target and whitelisted body fields', async () => {
        const result = await lastValueFrom(interceptor.intercept(context, handlerReturning('ok')));

        expect(result).toBe('ok');
        expect(service.record).toHaveBeenCalledWith({
          staffId,
          action: 'bib.reject',
          targetType: 'race_entry',
          targetId: 'entry-1',
          detail: { reason: 'blurry' },
        });
      });

      describe('when the free text is longer than 500 characters', () => {
        it('trims it to 500 characters', async () => {
          request.body = { reason: 'x'.repeat(900) };

          await lastValueFrom(interceptor.intercept(context, handlerReturning(undefined)));

          expect(service.record.mock.calls[0]?.[0].detail?.reason).toHaveLength(500);
        });
      });

      describe('when no whitelisted field is present or the options list none', () => {
        it('records null detail', async () => {
          reflector.get.mockReturnValue({ ...options, bodyFields: undefined });

          await lastValueFrom(interceptor.intercept(context, handlerReturning(undefined)));

          expect(service.record.mock.calls[0]?.[0].detail).toBeNull();
        });
      });

      describe('when a whitelisted field is not a string', () => {
        it('omits it', async () => {
          request.body = { reason: 42 };

          await lastValueFrom(interceptor.intercept(context, handlerReturning(undefined)));

          expect(service.record.mock.calls[0]?.[0].detail).toBeNull();
        });
      });

      describe('when the request has no body', () => {
        it('records null detail', async () => {
          request.body = undefined;

          await lastValueFrom(interceptor.intercept(context, handlerReturning(undefined)));

          expect(service.record.mock.calls[0]?.[0].detail).toBeNull();
        });
      });
    });

    describe('when the handler throws', () => {
      it('rethrows and records nothing', async () => {
        const failing: CallHandler = { handle: () => throwError(() => new Error('boom')) };

        await expect(lastValueFrom(interceptor.intercept(context, failing))).rejects.toThrow('boom');
        expect(service.record).not.toHaveBeenCalled();
      });
    });

    describe('when recording fails', () => {
      it('leaves the response unaffected', async () => {
        service.record.mockRejectedValue(new Error('unexpected'));

        const result = await lastValueFrom(interceptor.intercept(context, handlerReturning('ok')));

        expect(result).toBe('ok');
      });
    });

    describe('when the request carries no staff id', () => {
      it('skips recording', async () => {
        request.staffId = undefined;

        const result = await lastValueFrom(interceptor.intercept(context, handlerReturning('ok')));

        expect(result).toBe('ok');
        expect(service.record).not.toHaveBeenCalled();
      });
    });
  });
});

import { Injectable, Logger, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { mergeMap, type Observable } from 'rxjs';
import type { StaffAuthenticatedRequest } from '../staff-auth/staff.guard';
import type { StaffAuditDetail } from './staff-audit-entry';
import { STAFF_AUDITED_KEY, type StaffAuditedOptions } from './staff-audited.decorator';
import { StaffAuditService } from './staff-audit.service';

const DETAIL_MAX_LENGTH = 500;

type AuditedRequest = StaffAuthenticatedRequest & { body?: Record<string, unknown> };

function pickDetail(body: Record<string, unknown> | undefined, fields: readonly string[]): StaffAuditDetail | null {
  const detail: StaffAuditDetail = {};

  for (const field of fields) {
    const value = body?.[field];

    if (typeof value === 'string') {
      detail[field] = value.slice(0, DETAIL_MAX_LENGTH);
    }
  }

  return Object.keys(detail).length > 0 ? detail : null;
}

function targetIdOf(request: AuditedRequest, options: StaffAuditedOptions, response: unknown): string {
  if (options.targetResponseField !== undefined) {
    const value = (response as Record<string, unknown> | null | undefined)?.[options.targetResponseField];

    return typeof value === 'string' ? value : '';
  }

  const param = request.params[options.targetParam];

  return typeof param === 'string' ? param : '';
}

function targetSourceOf(options: StaffAuditedOptions): string {
  return options.targetResponseField ?? options.targetParam;
}

@Injectable()
export class StaffAuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger(StaffAuditInterceptor.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly service: StaffAuditService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const options = this.reflector.get<StaffAuditedOptions | undefined>(STAFF_AUDITED_KEY, context.getHandler());

    if (options === undefined) {
      return next.handle();
    }

    const request = context.switchToHttp().getRequest<AuditedRequest>();

    return next.handle().pipe(
      mergeMap(async (value: unknown): Promise<unknown> => {
        await this.record(request, options, value);

        return value;
      }),
    );
  }

  private async record(request: AuditedRequest, options: StaffAuditedOptions, response: unknown): Promise<void> {
    const staffId = request.staffId;

    if (staffId === undefined) {
      this.logger.error(`staff_audit_staff_id_missing action=${options.action}`);

      return;
    }

    const targetId = targetIdOf(request, options, response);

    if (targetId === '') {
      this.logger.error(
        `staff_audit_target_id_empty action=${options.action} staffId=${staffId} param=${targetSourceOf(options)}`,
      );
    }

    await this.service.record({
      staffId,
      action: options.action,
      targetType: options.targetType,
      targetId,
      detail: pickDetail(request.body, options.bodyFields ?? []),
    });
  }
}

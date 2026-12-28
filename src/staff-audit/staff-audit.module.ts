import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { StaffAuditInterceptor } from './staff-audit.interceptor';
import { StaffAuditDb } from './staff-audit.db';
import { StaffAuditService } from './staff-audit.service';

@Module({
  providers: [StaffAuditDb, StaffAuditService, { provide: APP_INTERCEPTOR, useClass: StaffAuditInterceptor }],
})
export class StaffAuditModule {}

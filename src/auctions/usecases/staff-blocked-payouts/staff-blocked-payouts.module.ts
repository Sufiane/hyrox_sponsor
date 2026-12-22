import { Module } from '@nestjs/common';
import { StaffAuthModule } from '../../../staff-auth/staff-auth.module';
import { NotifyBlockedPayoutsModule } from '../notify-blocked-payouts/notify-blocked-payouts.module';
import { StaffBlockedPayoutsController } from './staff-blocked-payouts.controller';
import { StaffBlockedPayoutsUsecase } from './staff-blocked-payouts.usecase';
import { StaffBlockedPayoutsUsecaseDb } from './staff-blocked-payouts.usecase.db';

@Module({
  imports: [StaffAuthModule, NotifyBlockedPayoutsModule],
  controllers: [StaffBlockedPayoutsController],
  providers: [StaffBlockedPayoutsUsecase, StaffBlockedPayoutsUsecaseDb],
})
export class StaffBlockedPayoutsModule {}

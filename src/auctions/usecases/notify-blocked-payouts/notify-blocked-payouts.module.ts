import { Module } from '@nestjs/common';
import { NotificationsModule } from '../../../notifications/notifications.module';
import { BlockedPayoutsNotifier } from './blocked-payouts-notifier';
import { NotifyBlockedPayoutsUsecase } from './notify-blocked-payouts.usecase';
import { NotifyBlockedPayoutsUsecaseDb } from './notify-blocked-payouts.usecase.db';

@Module({
  imports: [NotificationsModule],
  providers: [NotifyBlockedPayoutsUsecase, NotifyBlockedPayoutsUsecaseDb, BlockedPayoutsNotifier],
  exports: [NotifyBlockedPayoutsUsecase, BlockedPayoutsNotifier],
})
export class NotifyBlockedPayoutsModule {}

import { Module } from '@nestjs/common';
import { NotificationsModule } from '../../../notifications/notifications.module';
import { NotifyPreOpenPayoutsUsecase } from './notify-pre-open-payouts.usecase';
import { NotifyPreOpenPayoutsUsecaseDb } from './notify-pre-open-payouts.usecase.db';
import { PreOpenPayoutsNotifier } from './pre-open-payouts-notifier';

@Module({
  imports: [NotificationsModule],
  providers: [NotifyPreOpenPayoutsUsecase, NotifyPreOpenPayoutsUsecaseDb, PreOpenPayoutsNotifier],
  exports: [NotifyPreOpenPayoutsUsecase],
})
export class NotifyPreOpenPayoutsModule {}

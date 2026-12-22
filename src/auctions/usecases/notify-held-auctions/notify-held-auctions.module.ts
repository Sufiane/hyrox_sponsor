import { Module } from '@nestjs/common';
import { NotificationsModule } from '../../../notifications/notifications.module';
import { HeldAuctionsNotifier } from './held-auctions-notifier';
import { NotifyHeldAuctionsUsecase } from './notify-held-auctions.usecase';
import { NotifyHeldAuctionsUsecaseDb } from './notify-held-auctions.usecase.db';

@Module({
  imports: [NotificationsModule],
  providers: [NotifyHeldAuctionsUsecase, NotifyHeldAuctionsUsecaseDb, HeldAuctionsNotifier],
  exports: [NotifyHeldAuctionsUsecase],
})
export class NotifyHeldAuctionsModule {}

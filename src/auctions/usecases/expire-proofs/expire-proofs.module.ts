import { Module } from '@nestjs/common';
import { NotificationsModule } from '../../../notifications/notifications.module';
import { StripeModule } from '../../../stripe/stripe.module';
import { ExpireNotifier } from './expire-notifier';
import { ExpireProofsUsecase } from './expire-proofs.usecase';
import { ExpireProofsUsecaseDb } from './expire-proofs.usecase.db';

@Module({
  imports: [StripeModule, NotificationsModule],
  providers: [ExpireProofsUsecase, ExpireProofsUsecaseDb, ExpireNotifier],
  exports: [ExpireProofsUsecase],
})
export class ExpireProofsModule {}

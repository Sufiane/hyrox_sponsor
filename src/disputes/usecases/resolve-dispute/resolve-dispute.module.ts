import { Module } from '@nestjs/common';
import { NotificationsModule } from '../../../notifications/notifications.module';
import { StripeModule } from '../../../stripe/stripe.module';
import { ResolveDisputeUsecase } from './resolve-dispute.usecase';
import { ResolveDisputeUsecaseDb } from './resolve-dispute.usecase.db';

@Module({
  imports: [StripeModule, NotificationsModule],
  providers: [ResolveDisputeUsecase, ResolveDisputeUsecaseDb],
  exports: [ResolveDisputeUsecase],
})
export class ResolveDisputeModule {}

import { Module } from '@nestjs/common';
import { StripeModule } from '../../../stripe/stripe.module';
import { ResolveDisputeUsecase } from './resolve-dispute.usecase';
import { ResolveDisputeUsecaseDb } from './resolve-dispute.usecase.db';

@Module({
  imports: [StripeModule],
  providers: [ResolveDisputeUsecase, ResolveDisputeUsecaseDb],
  exports: [ResolveDisputeUsecase],
})
export class ResolveDisputeModule {}

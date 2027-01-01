import { Module } from '@nestjs/common';
import { NotificationsModule } from '../../../notifications/notifications.module';
import { ReviewProofNotifier } from './review-proof-notifier';
import { ReviewProofUsecase } from './review-proof.usecase';
import { ReviewProofUsecaseDb } from './review-proof.usecase.db';

@Module({
  imports: [NotificationsModule],
  providers: [ReviewProofUsecase, ReviewProofUsecaseDb, ReviewProofNotifier],
  exports: [ReviewProofUsecase],
})
export class ReviewProofModule {}

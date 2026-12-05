import { Module } from '@nestjs/common';
import { ReviewProofUsecase } from './review-proof.usecase';
import { ReviewProofUsecaseDb } from './review-proof.usecase.db';

@Module({
  providers: [ReviewProofUsecase, ReviewProofUsecaseDb],
  exports: [ReviewProofUsecase],
})
export class ReviewProofModule {}

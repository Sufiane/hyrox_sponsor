import { Module } from '@nestjs/common';
import { StorageModule } from '../../../storage/storage.module';
import { SubmitProofUsecase } from './submit-proof.usecase';
import { SubmitProofUsecaseDb } from './submit-proof.usecase.db';

@Module({
  imports: [StorageModule],
  providers: [SubmitProofUsecase, SubmitProofUsecaseDb],
  exports: [SubmitProofUsecase],
})
export class SubmitProofModule {}

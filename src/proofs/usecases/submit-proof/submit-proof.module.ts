import { Module } from '@nestjs/common';
import { MediaModule } from '../../../media/media.module';
import { StorageModule } from '../../../storage/storage.module';
import { SubmitProofUsecase } from './submit-proof.usecase';
import { SubmitProofUsecaseDb } from './submit-proof.usecase.db';

@Module({
  imports: [StorageModule, MediaModule],
  providers: [SubmitProofUsecase, SubmitProofUsecaseDb],
  exports: [SubmitProofUsecase],
})
export class SubmitProofModule {}

import { Module } from '@nestjs/common';
import { ReverseStrikeUsecase } from './reverse-strike.usecase';
import { ReverseStrikeUsecaseDb } from './reverse-strike.usecase.db';

@Module({
  providers: [ReverseStrikeUsecase, ReverseStrikeUsecaseDb],
  exports: [ReverseStrikeUsecase],
})
export class ReverseStrikeModule {}

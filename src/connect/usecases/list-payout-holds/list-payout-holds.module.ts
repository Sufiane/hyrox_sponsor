import { Module } from '@nestjs/common';
import { ListPayoutHoldsUsecase } from './list-payout-holds.usecase';
import { ListPayoutHoldsUsecaseDb } from './list-payout-holds.usecase.db';

@Module({
  providers: [ListPayoutHoldsUsecase, ListPayoutHoldsUsecaseDb],
  exports: [ListPayoutHoldsUsecase],
})
export class ListPayoutHoldsModule {}

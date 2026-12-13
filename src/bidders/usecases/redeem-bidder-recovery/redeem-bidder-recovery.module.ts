import { Module } from '@nestjs/common';
import { BidderRecoveryTokenModule } from '../../bidder-recovery-token.module';
import { BidderTokenModule } from '../../bidder-token.module';
import { RedeemBidderRecoveryUsecase } from './redeem-bidder-recovery.usecase';
import { RedeemBidderRecoveryUsecaseDb } from './redeem-bidder-recovery.usecase.db';

@Module({
  imports: [BidderRecoveryTokenModule, BidderTokenModule],
  providers: [RedeemBidderRecoveryUsecase, RedeemBidderRecoveryUsecaseDb],
  exports: [RedeemBidderRecoveryUsecase],
})
export class RedeemBidderRecoveryModule {}

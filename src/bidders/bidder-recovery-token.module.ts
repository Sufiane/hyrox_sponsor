import { Module } from '@nestjs/common';
import { BidderRecoveryConfig } from './bidder-recovery.config';
import { BidderRecoveryTokenService } from './bidder-recovery-token.service';

@Module({
  providers: [BidderRecoveryConfig, BidderRecoveryTokenService],
  exports: [BidderRecoveryConfig, BidderRecoveryTokenService],
})
export class BidderRecoveryTokenModule {}

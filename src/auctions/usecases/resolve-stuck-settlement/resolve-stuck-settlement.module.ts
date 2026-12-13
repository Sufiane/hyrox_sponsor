import { Module } from '@nestjs/common';
import { StaffAuthModule } from '../../../staff-auth/staff-auth.module';
import { StripeModule } from '../../../stripe/stripe.module';
import { SettleAuctionsModule } from '../settle-auctions/settle-auctions.module';
import { ResolveStuckSettlementUsecase } from './resolve-stuck-settlement.usecase';
import { StaffSettlementController } from './staff-settlement.controller';

@Module({
  imports: [SettleAuctionsModule, StripeModule, StaffAuthModule],
  controllers: [StaffSettlementController],
  providers: [ResolveStuckSettlementUsecase],
})
export class ResolveStuckSettlementModule {}

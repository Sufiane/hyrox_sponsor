import { Module } from '@nestjs/common';
import { AthletesModule } from '../athletes/athletes.module';
import { AuthModule } from '../auth/auth.module';
import { StripeModule } from '../stripe/stripe.module';
import { ConnectAccountUpdatedHandler } from './connect-account-updated.handler';
import { ConnectController } from './connect.controller';
import { ConnectService } from './connect.service';
import { ListPayoutHoldsModule } from './usecases/list-payout-holds/list-payout-holds.module';

@Module({
  imports: [AthletesModule, AuthModule, StripeModule, ListPayoutHoldsModule],
  controllers: [ConnectController],
  providers: [ConnectService, ConnectAccountUpdatedHandler],
  exports: [ConnectService],
})
export class ConnectModule {}

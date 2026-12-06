import { Module } from '@nestjs/common';
import { StaffAuthModule } from '../staff-auth/staff-auth.module';
import { BidderDisputeController } from './bidder-dispute.controller';
import { DisputeDb } from './dispute.db';
import { DisputeService } from './dispute.service';
import { StaffDisputeController } from './staff-dispute.controller';
import { RaiseDisputeModule } from './usecases/raise-dispute/raise-dispute.module';
import { ResolveDisputeModule } from './usecases/resolve-dispute/resolve-dispute.module';

@Module({
  imports: [StaffAuthModule, RaiseDisputeModule, ResolveDisputeModule],
  controllers: [BidderDisputeController, StaffDisputeController],
  providers: [DisputeService, DisputeDb],
  exports: [DisputeService],
})
export class DisputesModule {}

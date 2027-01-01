import { Module } from '@nestjs/common';
import { BidderAuthenticatorModule } from '../bidder-portal/bidder-authenticator.module';
import { BidderExportController } from './bidder-export.controller';
import { BidderExportDb } from './bidder-export.db';
import { BidderExportService } from './bidder-export.service';

@Module({
  imports: [BidderAuthenticatorModule],
  controllers: [BidderExportController],
  providers: [BidderExportService, BidderExportDb],
})
export class BidderExportModule {}

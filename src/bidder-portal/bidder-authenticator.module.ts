import { Module } from '@nestjs/common';
import { BidderTokenModule } from '../bidders/bidder-token.module';
import { BidderAuthenticator } from './bidder-authenticator';
import { BidderPortalDb } from './bidder-portal.db';

@Module({
  imports: [BidderTokenModule],
  providers: [BidderPortalDb, BidderAuthenticator],
  exports: [BidderPortalDb, BidderAuthenticator],
})
export class BidderAuthenticatorModule {}

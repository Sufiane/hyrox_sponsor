import { Module } from '@nestjs/common';
import { PublicAuctionsController } from './public-auctions.controller';
import { PublicAuctionsDb } from './public-auctions.db';
import { PublicAuctionsService } from './public-auctions.service';

@Module({
  controllers: [PublicAuctionsController],
  providers: [PublicAuctionsService, PublicAuctionsDb],
})
export class PublicAuctionsModule {}

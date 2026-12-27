import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ListPublicAuctionsQueryDto } from './dto/list-public-auctions-query.dto';
import { PublicAuctionParamsDto } from './dto/public-auction-params.dto';
import type { PublicAuctionDetail, PublicAuctionList } from './dto/public-auction-response';
import { PublicAuctionsService } from './public-auctions.service';

@Controller('public/auctions')
export class PublicAuctionsController {
  constructor(private readonly service: PublicAuctionsService) {}

  @Get()
  @Header('Cache-Control', 'public, max-age=10')
  @Throttle({ default: { limit: 45, ttl: 60_000 } })
  list(@Query() query: ListPublicAuctionsQueryDto): Promise<PublicAuctionList> {
    return this.service.list(query);
  }

  @Get(':auctionId')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  get(@Param() params: PublicAuctionParamsDto): Promise<PublicAuctionDetail> {
    return this.service.getDetail(params.auctionId);
  }
}

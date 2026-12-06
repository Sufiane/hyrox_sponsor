import { Body, Controller, Headers, Param, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuctionDisputeParamsDto } from './dto/auction-dispute-params.dto';
import { RaiseDisputeDto } from './dto/raise-dispute.dto';
import { DisputeService, type RaiseDisputeResponse } from './dispute.service';

const RAISE_DISPUTE_LIMIT = { default: { limit: 10, ttl: 60_000 } };

@Controller('auctions/:auctionId/disputes')
export class BidderDisputeController {
  constructor(private readonly service: DisputeService) {}

  @Post()
  @Throttle(RAISE_DISPUTE_LIMIT)
  async raise(
    @Param() params: AuctionDisputeParamsDto,
    @Body() body: RaiseDisputeDto,
    @Headers('x-bidder-token') bidderToken: string | undefined,
  ): Promise<RaiseDisputeResponse> {
    return this.service.raise({ auctionId: params.auctionId, bidderToken, reason: body.reason });
  }
}

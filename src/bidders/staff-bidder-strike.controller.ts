import { Body, Controller, Get, Header, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import type { StaffId } from '../common/ids';
import { StaffAudited } from '../staff-audit/staff-audited.decorator';
import { CurrentStaffId } from '../staff-auth/current-staff-id.decorator';
import { StaffGuard } from '../staff-auth/staff.guard';
import { BidderStrikeService, type BidderStrikeList } from './bidder-strike.service';
import { BanBidderBodyDto } from './dto/ban-bidder-body.dto';
import { BidderIdParamsDto } from './dto/bidder-id-params.dto';
import { BidderStrikeIdParamsDto } from './dto/bidder-strike-id-params.dto';

@Controller('staff')
@UseGuards(StaffGuard)
export class StaffBidderStrikeController {
  constructor(private readonly service: BidderStrikeService) {}

  @Get('bidders/:bidderId/strikes')
  @Header('Cache-Control', 'no-store')
  list(@Param() params: BidderIdParamsDto): Promise<BidderStrikeList> {
    return this.service.listStrikes(params.bidderId);
  }

  @StaffAudited({ action: 'bidder_strike.reverse', targetType: 'bidder_strike', targetParam: 'strikeId' })
  @Post('bidder-strikes/:strikeId/reverse')
  @HttpCode(204)
  reverse(@CurrentStaffId() staffId: StaffId, @Param() params: BidderStrikeIdParamsDto): Promise<void> {
    return this.service.reverseStrike(params.strikeId, staffId);
  }

  @StaffAudited({
    action: 'bidder.ban',
    targetType: 'bidder',
    targetParam: 'bidderId',
    bodyFields: ['durationDays', 'reason'],
  })
  @Post('bidders/:bidderId/ban')
  @HttpCode(204)
  ban(
    @CurrentStaffId() staffId: StaffId,
    @Param() params: BidderIdParamsDto,
    @Body() body: BanBidderBodyDto,
  ): Promise<void> {
    return this.service.ban(params.bidderId, staffId, { durationDays: body.durationDays });
  }

  @StaffAudited({ action: 'bidder.unban', targetType: 'bidder', targetParam: 'bidderId' })
  @Post('bidders/:bidderId/unban')
  @HttpCode(204)
  unban(@CurrentStaffId() staffId: StaffId, @Param() params: BidderIdParamsDto): Promise<void> {
    return this.service.unban(params.bidderId, staffId);
  }
}

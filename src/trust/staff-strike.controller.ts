import { Controller, Get, Header, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import type { StaffId } from '../common/ids';
import { CurrentStaffId } from '../staff-auth/current-staff-id.decorator';
import { StaffGuard } from '../staff-auth/staff.guard';
import { StaffAudited } from '../staff-audit/staff-audited.decorator';
import { AthleteIdParamsDto } from './dto/athlete-id-params.dto';
import { StrikeIdParamsDto } from './dto/strike-id-params.dto';
import { TrustService, type AthleteStrikeList } from './trust.service';

@Controller('staff')
@UseGuards(StaffGuard)
export class StaffStrikeController {
  constructor(private readonly service: TrustService) {}

  @Get('athletes/:athleteId/strikes')
  @Header('Cache-Control', 'no-store')
  list(@Param() params: AthleteIdParamsDto): Promise<AthleteStrikeList> {
    return this.service.listStrikes(params.athleteId);
  }

  @StaffAudited({ action: 'strike.reverse', targetType: 'strike', targetParam: 'strikeId' })
  @Post('strikes/:strikeId/reverse')
  @HttpCode(204)
  reverse(@CurrentStaffId() staffId: StaffId, @Param() params: StrikeIdParamsDto): Promise<void> {
    return this.service.reverseStrike(params.strikeId, staffId);
  }
}

import { Controller, Get, Header, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import type { StaffId } from '../../../common/ids';
import { RaceEntryParamsDto } from '../../../races/dto/race-entry-params.dto';
import { CurrentStaffId } from '../../../staff-auth/current-staff-id.decorator';
import { StaffGuard } from '../../../staff-auth/staff.guard';
import { StaffAudited } from '../../../staff-audit/staff-audited.decorator';
import { StaffBlockedPayoutsUsecase, type BlockedPayoutList } from './staff-blocked-payouts.usecase';

@Controller('staff/blocked-payouts')
@UseGuards(StaffGuard)
export class StaffBlockedPayoutsController {
  constructor(private readonly usecase: StaffBlockedPayoutsUsecase) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(): Promise<BlockedPayoutList> {
    return this.usecase.list(new Date());
  }

  @StaffAudited({ action: 'payout.nudge', targetType: 'race_entry', targetParam: 'raceEntryId' })
  @Post(':raceEntryId/nudge')
  @HttpCode(204)
  nudge(@CurrentStaffId() staffId: StaffId, @Param() params: RaceEntryParamsDto): Promise<void> {
    return this.usecase.nudge(params.raceEntryId, staffId, new Date());
  }
}

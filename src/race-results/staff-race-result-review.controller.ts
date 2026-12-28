import { Body, Controller, Get, Header, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import type { StaffId } from '../common/ids';
import { CurrentStaffId } from '../staff-auth/current-staff-id.decorator';
import { StaffGuard } from '../staff-auth/staff.guard';
import { StaffAudited } from '../staff-audit/staff-audited.decorator';
import { RaceResultIdParamsDto } from './dto/race-result-id-params.dto';
import { ApproveRaceResultDto, RejectRaceResultDto } from './dto/review-race-result.dto';
import { RaceResultService, type AwaitingReviewList, type StaffResultDetail } from './race-result.service';

@Controller('staff/race-results')
@UseGuards(StaffGuard)
export class StaffRaceResultReviewController {
  constructor(private readonly service: RaceResultService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  listAwaitingReview(): Promise<AwaitingReviewList> {
    return this.service.listAwaitingReview();
  }

  @Get(':raceResultId')
  @Header('Cache-Control', 'no-store')
  getDetail(@Param() params: RaceResultIdParamsDto): Promise<StaffResultDetail> {
    return this.service.getStaffDetail(params.raceResultId);
  }

  @StaffAudited({ action: 'result.approve', targetType: 'race_result', targetParam: 'raceResultId' })
  @Post(':raceResultId/approve')
  @HttpCode(204)
  approve(
    @CurrentStaffId() reviewerId: StaffId,
    @Param() params: RaceResultIdParamsDto,
    @Body() body: ApproveRaceResultDto,
  ): Promise<void> {
    return this.service.review({
      raceResultId: params.raceResultId,
      decision: 'APPROVE',
      reviewerId,
      expectedSubmittedAt: body.submittedAt,
      reason: null,
    });
  }

  @StaffAudited({
    action: 'result.reject',
    targetType: 'race_result',
    targetParam: 'raceResultId',
    bodyFields: ['reason'],
  })
  @Post(':raceResultId/reject')
  @HttpCode(204)
  reject(
    @CurrentStaffId() reviewerId: StaffId,
    @Param() params: RaceResultIdParamsDto,
    @Body() body: RejectRaceResultDto,
  ): Promise<void> {
    return this.service.review({
      raceResultId: params.raceResultId,
      decision: 'REJECT',
      reviewerId,
      expectedSubmittedAt: body.submittedAt,
      reason: body.reason,
    });
  }
}

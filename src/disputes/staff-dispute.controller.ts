import { Body, Controller, Get, Header, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { StaffGuard } from '../staff-auth/staff.guard';
import { StaffAudited } from '../staff-audit/staff-audited.decorator';
import { DisputeIdParamsDto } from './dto/dispute-id-params.dto';
import { ResolveDisputeDto } from './dto/resolve-dispute.dto';
import { DisputeService, type AwaitingArbitrationList } from './dispute.service';
import type { DisputeDetail } from './dispute.db';

@Controller('staff/disputes')
@UseGuards(StaffGuard)
export class StaffDisputeController {
  constructor(private readonly service: DisputeService) {}

  @Get('awaiting-arbitration')
  @Header('Cache-Control', 'no-store')
  listAwaitingArbitration(): Promise<AwaitingArbitrationList> {
    return this.service.listAwaitingArbitration();
  }

  @Get(':disputeId')
  @Header('Cache-Control', 'no-store')
  getDetail(@Param() params: DisputeIdParamsDto): Promise<DisputeDetail> {
    return this.service.getDetail(params.disputeId);
  }

  @StaffAudited({ action: 'dispute.claim', targetType: 'dispute', targetParam: 'disputeId' })
  @Post(':disputeId/claim')
  @HttpCode(204)
  claim(@Param() params: DisputeIdParamsDto): Promise<void> {
    return this.service.claim(params.disputeId);
  }

  @StaffAudited({
    action: 'dispute.refund',
    targetType: 'dispute',
    targetParam: 'disputeId',
    bodyFields: ['resolutionNotes'],
  })
  @Post(':disputeId/refund')
  @HttpCode(204)
  refund(@Param() params: DisputeIdParamsDto, @Body() body: ResolveDisputeDto): Promise<void> {
    return this.service.resolve({
      disputeId: params.disputeId,
      decision: 'REFUND',
      resolutionNotes: body.resolutionNotes ?? null,
    });
  }

  @StaffAudited({
    action: 'dispute.uphold',
    targetType: 'dispute',
    targetParam: 'disputeId',
    bodyFields: ['resolutionNotes'],
  })
  @Post(':disputeId/uphold')
  @HttpCode(204)
  uphold(@Param() params: DisputeIdParamsDto, @Body() body: ResolveDisputeDto): Promise<void> {
    return this.service.resolve({
      disputeId: params.disputeId,
      decision: 'UPHOLD',
      resolutionNotes: body.resolutionNotes ?? null,
    });
  }
}

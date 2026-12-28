import { Body, Controller, Get, Header, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import type { StaffId } from '../common/ids';
import { CurrentStaffId } from '../staff-auth/current-staff-id.decorator';
import { StaffGuard } from '../staff-auth/staff.guard';
import { StaffAudited } from '../staff-audit/staff-audited.decorator';
import { AuctionIdParamsDto } from './dto/auction-id-params.dto';
import { RejectProofDto } from './dto/reject-proof.dto';
import { ReviewedProofDto } from './dto/reviewed-proof.dto';
import { SponsorshipProofService, type AwaitingReviewList, type ProofMediaAccess } from './sponsorship-proof.service';

@Controller('staff/proofs')
@UseGuards(StaffGuard)
export class StaffProofReviewController {
  constructor(private readonly service: SponsorshipProofService) {}

  @Get('awaiting-review')
  @Header('Cache-Control', 'no-store')
  listAwaitingReview(): Promise<AwaitingReviewList> {
    return this.service.listAwaitingReview();
  }

  @Get(':auctionId/media-url')
  @Header('Cache-Control', 'no-store')
  getMediaUrl(@Param() params: AuctionIdParamsDto): Promise<ProofMediaAccess> {
    return this.service.getMediaAccess(params.auctionId);
  }

  @StaffAudited({ action: 'proof.approve', targetType: 'auction', targetParam: 'auctionId' })
  @Post(':auctionId/approve')
  @HttpCode(204)
  approve(
    @CurrentStaffId() staffId: StaffId,
    @Param() params: AuctionIdParamsDto,
    @Body() body: ReviewedProofDto,
  ): Promise<void> {
    return this.service.reviewProof({
      auctionId: params.auctionId,
      decision: 'APPROVE',
      reviewerId: staffId,
      reviewedMediaKey: body.reviewedMediaKey,
      reason: null,
    });
  }

  @StaffAudited({ action: 'proof.reject', targetType: 'auction', targetParam: 'auctionId', bodyFields: ['reason'] })
  @Post(':auctionId/reject')
  @HttpCode(204)
  reject(
    @CurrentStaffId() staffId: StaffId,
    @Param() params: AuctionIdParamsDto,
    @Body() body: RejectProofDto,
  ): Promise<void> {
    return this.service.reviewProof({
      auctionId: params.auctionId,
      decision: 'REJECT',
      reviewerId: staffId,
      reviewedMediaKey: body.reviewedMediaKey,
      reason: body.reason,
    });
  }
}

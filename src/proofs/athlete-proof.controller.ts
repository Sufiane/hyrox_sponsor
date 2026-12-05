import { Body, Controller, Get, Param, Post, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentAthleteId } from '../auth/current-athlete-id.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { AthleteId } from '../common/ids';
import { AuctionIdParamsDto } from './dto/auction-id-params.dto';
import { ConfirmProofDto } from './dto/confirm-proof.dto';
import { RequestProofUploadDto } from './dto/request-proof-upload.dto';
import type { OwnProofRecord } from './sponsorship-proof.db';
import { SponsorshipProofService } from './sponsorship-proof.service';
import type { ConfirmProofOutput, RequestProofUploadOutput } from './usecases/submit-proof/submit-proof-input';

const SUBMIT_LIMIT = { default: { limit: 10, ttl: 60_000 } };

export type OwnProofsResponse = { items: OwnProofRecord[] };

@Controller('athlete')
@UseGuards(JwtAuthGuard)
export class AthleteProofController {
  constructor(private readonly service: SponsorshipProofService) {}

  @Post('auctions/:auctionId/proof/upload-url')
  @Throttle(SUBMIT_LIMIT)
  requestUpload(
    @CurrentAthleteId() currentAthleteId: AthleteId | undefined,
    @Param() params: AuctionIdParamsDto,
    @Body() body: RequestProofUploadDto,
  ): Promise<RequestProofUploadOutput> {
    return this.service.requestUpload({
      athleteId: this.requireAthleteId(currentAthleteId),
      auctionId: params.auctionId,
      contentType: body.contentType,
      sizeBytes: body.sizeBytes,
    });
  }

  @Post('auctions/:auctionId/proof')
  @Throttle(SUBMIT_LIMIT)
  confirm(
    @CurrentAthleteId() currentAthleteId: AthleteId | undefined,
    @Param() params: AuctionIdParamsDto,
    @Body() body: ConfirmProofDto,
  ): Promise<ConfirmProofOutput> {
    return this.service.confirm({
      athleteId: this.requireAthleteId(currentAthleteId),
      auctionId: params.auctionId,
      key: body.key,
    });
  }

  @Get('proofs')
  async listOwn(@CurrentAthleteId() currentAthleteId: AthleteId | undefined): Promise<OwnProofsResponse> {
    const items = await this.service.listOwn(this.requireAthleteId(currentAthleteId));

    return { items };
  }

  private requireAthleteId(athleteId: AthleteId | undefined): AthleteId {
    if (athleteId == null) {
      throw new UnauthorizedException('invalid_token');
    }

    return athleteId;
  }
}

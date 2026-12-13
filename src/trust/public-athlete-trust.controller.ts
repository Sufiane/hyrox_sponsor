import { Controller, Get, Header, Param } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AthleteIdParamsDto } from './dto/athlete-id-params.dto';
import type { PublicAthleteTrust } from './dto/public-athlete-trust-response';
import { TrustScoreService } from './trust-score.service';

@Controller('public/athletes')
export class PublicAthleteTrustController {
  constructor(private readonly service: TrustScoreService) {}

  @Get(':athleteId/trust')
  @Header('Cache-Control', 'public, max-age=60')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async get(@Param() params: AthleteIdParamsDto): Promise<PublicAthleteTrust> {
    const trust = await this.service.getPublicForAthlete(params.athleteId);

    return { score: trust.score, band: trust.band };
  }
}

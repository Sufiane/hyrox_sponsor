import { Controller, Get, Header, UnauthorizedException, UseGuards } from '@nestjs/common';
import { CurrentAthleteId } from '../auth/current-athlete-id.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { AthleteId } from '../common/ids';
import type { AthleteTrust } from './dto/athlete-trust-response';
import { TrustScoreService } from './trust-score.service';

@Controller('athletes/me/trust')
@UseGuards(JwtAuthGuard)
export class AthleteTrustController {
  constructor(private readonly service: TrustScoreService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async get(@CurrentAthleteId() currentAthleteId: AthleteId | undefined): Promise<AthleteTrust> {
    if (currentAthleteId == null) {
      throw new UnauthorizedException('invalid_token');
    }

    return this.service.getForAthlete(currentAthleteId);
  }
}

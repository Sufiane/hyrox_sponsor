import { Controller, Get, Header, Param } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AthleteIdParamsDto } from '../trust/dto/athlete-id-params.dto';
import type { PublicAthleteProfile } from './dto/public-athlete-profile-response';
import { PublicAthletesService } from './public-athletes.service';

@Controller('public/athletes')
export class PublicAthletesController {
  constructor(private readonly service: PublicAthletesService) {}

  @Get(':athleteId')
  @Header('Cache-Control', 'public, max-age=60')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  get(@Param() params: AthleteIdParamsDto): Promise<PublicAthleteProfile> {
    return this.service.getProfile(params.athleteId);
  }
}

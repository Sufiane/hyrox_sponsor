import { Body, Controller, Get, Header, Patch, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentAthleteId } from '../auth/current-athlete-id.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { AthleteId } from '../common/ids';
import { AthleteProfileService } from './athlete-profile.service';
import type { AthleteProfileResponse } from './dto/athlete-profile-response';
import { UpdateAthleteProfileDto } from './dto/update-athlete-profile.dto';

const UPDATE_LIMIT = { default: { limit: 10, ttl: 60_000 } };

@Controller('athletes/me/profile')
@UseGuards(JwtAuthGuard)
export class AthleteProfileController {
  constructor(private readonly service: AthleteProfileService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async get(@CurrentAthleteId() currentAthleteId: AthleteId | undefined): Promise<AthleteProfileResponse> {
    return this.service.get(this.requireAthleteId(currentAthleteId));
  }

  @Patch()
  @Header('Cache-Control', 'no-store')
  @Throttle(UPDATE_LIMIT)
  async update(
    @CurrentAthleteId() currentAthleteId: AthleteId | undefined,
    @Body() dto: UpdateAthleteProfileDto,
  ): Promise<AthleteProfileResponse> {
    return this.service.update(this.requireAthleteId(currentAthleteId), dto);
  }

  private requireAthleteId(athleteId: AthleteId | undefined): AthleteId {
    if (athleteId == null) {
      throw new UnauthorizedException('invalid_token');
    }

    return athleteId;
  }
}

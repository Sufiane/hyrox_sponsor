import { Body, Controller, Param, Post, UnauthorizedException, UseGuards } from '@nestjs/common';
import { AthleteParamsDto } from '../athletes/dto/athlete-params.dto';
import { CurrentAthleteId } from '../auth/current-athlete-id.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { AthleteId } from '../common/ids';
import { LogRaceDto } from './dto/log-race.dto';
import { RaceEntryService } from './race-entry.service';
import type { LogRaceResult } from './usecases/log-race/log-race.usecase';

@Controller('athletes/:athleteId/race-entries')
@UseGuards(JwtAuthGuard)
export class RaceEntryController {
  constructor(private readonly service: RaceEntryService) {}

  @Post()
  logRace(
    @CurrentAthleteId() currentAthleteId: AthleteId | undefined,
    @Param() params: AthleteParamsDto,
    @Body() body: LogRaceDto,
  ): Promise<LogRaceResult> {
    return this.service.logRace({
      currentAthleteId: this.requireAthleteId(currentAthleteId),
      targetAthleteId: params.athleteId,
      input: {
        name: body.name,
        location: body.location,
        date: body.date,
        timezone: body.timezone,
        division: body.division,
      },
    });
  }

  private requireAthleteId(athleteId: AthleteId | undefined): AthleteId {
    if (athleteId == null) {
      throw new UnauthorizedException('invalid_token');
    }

    return athleteId;
  }
}

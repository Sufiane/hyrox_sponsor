import { Body, Controller, Get, Header, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { StaffAudited } from '../staff-audit/staff-audited.decorator';
import { StaffGuard } from '../staff-auth/staff.guard';
import { CreateRaceDto } from './dto/create-race.dto';
import { ListStaffRacesQueryDto } from './dto/list-staff-races-query.dto';
import { RaceIdParamsDto } from './dto/race-id-params.dto';
import { UpdateRaceDto } from './dto/update-race.dto';
import { StaffRaceService } from './staff-race.service';

type StaffRace = Awaited<ReturnType<StaffRaceService['getById']>>;

@Controller('staff/races')
@UseGuards(StaffGuard)
export class StaffRaceController {
  constructor(private readonly service: StaffRaceService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@Query() query: ListStaffRacesQueryDto): Promise<StaffRace[]> {
    return this.service.list(query.includeArchived === true);
  }

  @Get(':raceId')
  @Header('Cache-Control', 'no-store')
  getById(@Param() params: RaceIdParamsDto): Promise<StaffRace> {
    return this.service.getById(params.raceId);
  }

  @StaffAudited({ action: 'race.create', targetType: 'race', targetResponseField: 'id' })
  @Post()
  create(@Body() body: CreateRaceDto): Promise<StaffRace> {
    return this.service.create(body);
  }

  @StaffAudited({ action: 'race.update', targetType: 'race', targetParam: 'raceId' })
  @Patch(':raceId')
  update(@Param() params: RaceIdParamsDto, @Body() body: UpdateRaceDto): Promise<StaffRace> {
    return this.service.update(params.raceId, body);
  }

  @StaffAudited({ action: 'race.archive', targetType: 'race', targetParam: 'raceId' })
  @Post(':raceId/archive')
  @HttpCode(204)
  archive(@Param() params: RaceIdParamsDto): Promise<void> {
    return this.service.archive(params.raceId);
  }

  @StaffAudited({ action: 'race.unarchive', targetType: 'race', targetParam: 'raceId' })
  @Post(':raceId/unarchive')
  @HttpCode(204)
  unarchive(@Param() params: RaceIdParamsDto): Promise<void> {
    return this.service.unarchive(params.raceId);
  }
}

import type { AthleteExportJson } from '@hyrox-sponsor/shared/data-export';
import { Controller, Get, Header, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentAthleteId } from '../auth/current-athlete-id.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { AthleteId } from '../common/ids';
import { AthleteExportService } from './athlete-export.service';

const EXPORT_LIMIT = { default: { limit: 3, ttl: 60_000 } };
const DATE_LENGTH = 10;

@Controller('athletes/me/export')
@UseGuards(JwtAuthGuard)
export class AthleteExportController {
  constructor(private readonly service: AthleteExportService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @Throttle(EXPORT_LIMIT)
  async export(
    @CurrentAthleteId() currentAthleteId: AthleteId | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AthleteExportJson> {
    if (currentAthleteId == null) {
      throw new UnauthorizedException('invalid_token');
    }

    const json = await this.service.export(currentAthleteId);
    const date = json.exportedAt.slice(0, DATE_LENGTH);

    response.setHeader('Content-Disposition', `attachment; filename="hyrox-athlete-export-${date}.json"`);

    return json;
  }
}

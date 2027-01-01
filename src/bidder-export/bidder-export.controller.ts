import type { BidderExportJson } from '@hyrox-sponsor/shared/data-export';
import { Controller, Get, Header, Headers, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { BidderExportService } from './bidder-export.service';

const EXPORT_LIMIT = { default: { limit: 3, ttl: 60_000 } };
const DATE_LENGTH = 10;

@Controller('bidders/me/export')
export class BidderExportController {
  constructor(private readonly service: BidderExportService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @Throttle(EXPORT_LIMIT)
  async export(
    @Headers('x-bidder-token') bidderToken: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<BidderExportJson> {
    const json = await this.service.export(bidderToken);
    const date = json.exportedAt.slice(0, DATE_LENGTH);

    response.setHeader('Content-Disposition', `attachment; filename="hyrox-bidder-export-${date}.json"`);

    return json;
  }
}

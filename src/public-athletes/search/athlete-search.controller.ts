import { Controller, Get, Header, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AthleteSearchService } from './athlete-search.service';
import { AthleteSearchQueryDto } from './dto/athlete-search-query.dto';
import type { AthleteSearchResponse } from './dto/athlete-search-response';

@Controller('public/athletes')
export class AthleteSearchController {
  constructor(private readonly service: AthleteSearchService) {}

  @Get()
  @Header('Cache-Control', 'public, max-age=60')
  @Throttle({ default: { limit: 45, ttl: 60_000 } })
  search(@Query() query: AthleteSearchQueryDto): Promise<AthleteSearchResponse> {
    return this.service.search(query);
  }
}

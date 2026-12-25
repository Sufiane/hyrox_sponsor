import { Injectable, Logger } from '@nestjs/common';
import { InvalidValueError } from '../../common/domain-error';
import { displayName } from '../../public-results/display-name';
import { TrustScoreService } from '../../trust/trust-score.service';
import { decodeSearchCursor, encodeSearchCursor, type SearchCursor } from './athlete-search-cursor';
import { AthleteSearchDb, type AthleteSearchRecord } from './athlete-search.db';
import type { AthleteSearchQueryDto } from './dto/athlete-search-query.dto';
import type { AthleteSearchItemResponse, AthleteSearchResponse } from './dto/athlete-search-response';
import { parseSearchTerm } from './search-term';

@Injectable()
export class AthleteSearchService {
  private readonly logger = new Logger(AthleteSearchService.name);

  constructor(
    private readonly db: AthleteSearchDb,
    private readonly trustScores: TrustScoreService,
  ) {}

  async search(query: AthleteSearchQueryDto): Promise<AthleteSearchResponse> {
    const term = parseSearchTerm(query.q);
    const after = this.decodeCursor(query);
    const rows = await this.db.searchAthletes({
      filters: {
        term,
        raceId: query.raceId ?? null,
        division: query.division ?? null,
        openOnly: query.hasOpenAuctions === true,
        now: new Date(),
      },
      after,
      sort: query.sort,
      take: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    const trust = await this.trustScores.getPublicForAthletes(page.map((row) => row.id));
    const items: AthleteSearchItemResponse[] = [];

    for (const row of page) {
      const rowTrust = trust.get(row.id);

      if (rowTrust == null) {
        this.logger.warn(`Athlete ${row.id} vanished while building search results`);
      } else {
        items.push({
          id: row.id,
          displayName: displayName(row.name),
          trust: rowTrust,
          lifetimeSponsorshipCents: row.lifetimeSponsorshipCents,
          upcomingRaceCount: row.upcomingRaceCount,
          hasOpenAuctions: row.hasOpenAuctions,
        });
      }
    }

    return { items, nextCursor: rows.length > query.limit ? this.nextCursor(query, page) : null };
  }

  private decodeCursor(query: AthleteSearchQueryDto): SearchCursor | null {
    if (query.cursor == null) {
      return null;
    }

    const cursor = decodeSearchCursor(query.cursor);

    if (cursor.sort !== query.sort) {
      throw new InvalidValueError('cursor_invalid');
    }

    return cursor;
  }

  private nextCursor(query: AthleteSearchQueryDto, page: AthleteSearchRecord[]): string {
    const last = page[page.length - 1];

    return encodeSearchCursor({
      sort: query.sort,
      value: query.sort === 'name' ? last.name : last.lifetimeSponsorshipCents,
      id: last.id,
    });
  }
}

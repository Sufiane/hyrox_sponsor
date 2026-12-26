import {
  ATHLETE_SEARCH_DIRS,
  ATHLETE_SEARCH_SORTS,
  ATHLETE_SEARCH_TRUST_BANDS,
  defaultDirFor,
  type AthleteSearchBand,
  type AthleteSearchDir,
  type AthleteSearchSort,
} from '@hyrox-sponsor/shared/athlete-search';
import { Injectable, Logger } from '@nestjs/common';
import { countryCode, type CountryCode } from '../../common/country-code';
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
    const trustBand = this.parseTrustBand(query.trustBand);
    const sort = this.parseSort(query.sort);
    const dir = this.parseDir(query.dir, sort);

    this.assertRaceForFinish(sort, query);

    const after = this.decodeCursor(query, sort, dir);
    const rows = await this.db.searchAthletes({
      filters: {
        term,
        raceId: query.raceId ?? null,
        division: query.division ?? null,
        gender: query.gender ?? null,
        raceWithinDays: query.raceWithinDays ?? null,
        openOnly: query.hasOpenAuctions === true,
        trustBand,
        country: this.parseCountry(query.country),
        now: new Date(),
      },
      after,
      sort,
      dir,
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
          country: row.country,
          trust: rowTrust,
          lifetimeSponsorshipCents: row.lifetimeSponsorshipCents,
          upcomingRaceCount: row.upcomingRaceCount,
          hasOpenAuctions: row.hasOpenAuctions,
        });
      }
    }

    return { items, nextCursor: rows.length > query.limit ? this.nextCursor(sort, dir, page) : null };
  }

  private parseSort(raw: string | undefined): AthleteSearchSort {
    if (raw === undefined) {
      return 'name';
    }

    const sort = ATHLETE_SEARCH_SORTS.find((candidate) => candidate === raw);

    if (sort === undefined) {
      this.logger.warn(`Athlete search rejected unknown sort "${raw}"`);

      throw new InvalidValueError('sort_invalid');
    }

    return sort;
  }

  private parseTrustBand(raw: string | undefined): AthleteSearchBand | null {
    if (raw === undefined) {
      return null;
    }

    const band = ATHLETE_SEARCH_TRUST_BANDS.find((candidate) => candidate === raw);

    if (band === undefined) {
      this.logger.warn(`Athlete search rejected unknown trustBand "${raw}"`);

      throw new InvalidValueError('trust_band_invalid');
    }

    return band;
  }

  private parseCountry(raw: string | undefined): CountryCode | null {
    if (raw === undefined) {
      return null;
    }

    try {
      return countryCode(raw);
    } catch (error) {
      if (error instanceof InvalidValueError) {
        this.logger.warn('Athlete search rejected an invalid country filter');
      }

      throw error;
    }
  }

  private parseDir(raw: string | undefined, sort: AthleteSearchSort): AthleteSearchDir {
    if (raw === undefined) {
      return defaultDirFor(sort);
    }

    const dir = ATHLETE_SEARCH_DIRS.find((candidate) => candidate === raw);

    if (dir === undefined) {
      this.logger.warn(`Athlete search rejected unknown dir "${raw}"`);

      throw new InvalidValueError('dir_invalid');
    }

    return dir;
  }

  private assertRaceForFinish(sort: AthleteSearchSort, query: AthleteSearchQueryDto): void {
    if (sort === 'finish' && query.raceId == null) {
      this.logger.warn('Athlete search rejected finish sort without a raceId');

      throw new InvalidValueError('race_required_for_finish_sort');
    }
  }

  private decodeCursor(
    query: AthleteSearchQueryDto,
    sort: AthleteSearchSort,
    dir: AthleteSearchDir,
  ): SearchCursor | null {
    if (query.cursor == null) {
      return null;
    }

    const cursor = decodeSearchCursor(query.cursor);

    if (cursor.sort !== sort || cursor.dir !== dir) {
      throw new InvalidValueError('cursor_invalid');
    }

    return cursor;
  }

  private nextCursor(sort: AthleteSearchSort, dir: AthleteSearchDir, page: AthleteSearchRecord[]): string {
    const last = page[page.length - 1];

    return encodeSearchCursor({ sort, dir, value: this.cursorValue(sort, last), id: last.id });
  }

  private cursorValue(sort: AthleteSearchSort, last: AthleteSearchRecord): string | number | null {
    if (sort === 'name') {
      return last.name;
    }

    if (sort === 'sponsored') {
      return last.lifetimeSponsorshipCents;
    }

    if (sort === 'trust') {
      return last.trustScore;
    }

    if (sort === 'finish') {
      return last.finishTimeSeconds;
    }

    return last.nextRaceDate?.toISOString() ?? null;
  }
}

import { Injectable, Logger } from '@nestjs/common';
import { NotFoundError } from '../common/domain-error';
import type { AthleteId } from '../common/ids';
import { displayName } from '../public-results/display-name';
import { TrustScoreService } from '../trust/trust-score.service';
import type { PublicAthleteProfile, PublicProfileEntry } from './dto/public-athlete-profile-response';
import { PublicAthletesDb, type ProfileEntryRecord, type ProfileRecord } from './public-athletes.db';
import { buildZones } from './zone-state';

const ENTRY_LIMIT = 50;

@Injectable()
export class PublicAthletesService {
  private readonly logger = new Logger(PublicAthletesService.name);

  constructor(
    private readonly db: PublicAthletesDb,
    private readonly trustScores: TrustScoreService,
  ) {}

  async getProfile(id: AthleteId): Promise<PublicAthleteProfile> {
    const record = this.requireVisible(id, await this.db.findProfile(id, ENTRY_LIMIT + 1, new Date()));
    const trust = await this.trustScores.getPublicForAthlete(id);

    return {
      displayName: displayName(record.name),
      country: record.country,
      trust,
      lifetimeSponsorshipCents: record.lifetimeSponsorshipCents,
      entriesTruncated: record.entries.length > ENTRY_LIMIT,
      entries: record.entries.slice(0, ENTRY_LIMIT).map((entry) => this.toPublicEntry(entry)),
    };
  }

  private toPublicEntry(entry: ProfileEntryRecord): PublicProfileEntry {
    return {
      raceId: entry.raceId,
      raceName: entry.raceName,
      location: entry.location,
      date: entry.date,
      timezone: entry.timezone,
      division: entry.division,
      result: entry.result,
      zones: entry.auctions == null ? null : buildZones(entry.auctions),
    };
  }

  private requireVisible(id: AthleteId, record: ProfileRecord | null): ProfileRecord {
    if (record == null || record.entries.length === 0) {
      this.logger.warn(`Public profile for athlete ${id} not found, banned or without verified entries`);

      throw new NotFoundError('athlete_not_found');
    }

    return record;
  }
}

import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AthleteSearchDir, AthleteSearchSort } from '@hyrox-sponsor/shared/athlete-search';
import type { CountryCode } from '../../common/country-code';
import { athleteId, type AthleteId } from '../../common/ids';
import { cents, type Cents } from '../../common/money';
import { publicCountry } from '../../athletes/public-country';
import { PrismaService } from '../../prisma/prisma.service';
import { PUBLIC_ENTRY_BASE } from '../../public-results/public-entry-where';
import {
  ENTRY_CAP,
  ENTRY_POINTS,
  MAX_SCORE,
  MIN_SCORE,
  RESULT_CAP,
  RESULT_POINTS,
  SPONSORSHIP_CAP,
  SPONSORSHIP_POINTS,
  STRIKE_PENALTY,
  TRUST_BAND_RANGES,
  TRUST_BASE_SCORE,
} from '../../trust/trust-score-policy';
import type { SearchCursor } from './athlete-search-cursor';
import {
  athleteSearchWhere,
  divisionsForGender,
  openAuctionWhere,
  raceWindowEnd,
  type SearchFilters,
} from './athlete-search-where';

export type AthleteSearchRecord = {
  id: AthleteId;
  name: string;
  country: CountryCode | null;
  lifetimeSponsorshipCents: Cents;
  upcomingRaceCount: number;
  hasOpenAuctions: boolean;
  nextRaceDate: Date | null;
  trustScore: number | null;
  finishTimeSeconds: number | null;
};

export type SearchQuery = {
  filters: SearchFilters;
  after: SearchCursor | null;
  sort: AthleteSearchSort;
  dir: AthleteSearchDir;
  take: number;
};

type RawSortValue = Date | number | string | null;
type RawRow = { id: string; sort_value: RawSortValue };
type RawExtras = Pick<AthleteSearchRecord, 'nextRaceDate' | 'trustScore' | 'finishTimeSeconds'>;

const NO_EXTRAS: RawExtras = { nextRaceDate: null, trustScore: null, finishTimeSeconds: null };

// Mirrors computeTrustScore and TrustSignalsDb.loadSignals; the int spec asserts parity for every athlete.
export function trustScoreSql(athlete: Prisma.Sql): Prisma.Sql {
  const entries = Prisma.sql`(SELECT COUNT(*)::int FROM race_entries te WHERE te.athlete_id = ${athlete}.id AND te.verification_status::text = 'VERIFIED')`;
  const results = Prisma.sql`(SELECT COUNT(*)::int FROM race_results tr JOIN race_entries tre ON tre.id = tr.race_entry_id WHERE tre.athlete_id = ${athlete}.id AND tr.status::text = 'VERIFIED')`;
  const sponsorships = Prisma.sql`(SELECT COUNT(*)::int FROM auctions tau JOIN race_entries tae ON tae.id = tau.race_entry_id WHERE tae.athlete_id = ${athlete}.id AND tau.outcome::text = 'COMPLETED')`;
  const strikes = Prisma.sql`(SELECT COUNT(*)::int FROM strikes ts WHERE ts.athlete_id = ${athlete}.id AND (ts.excluded_from_count IS NULL OR ts.excluded_from_count = false))`;

  return Prisma.sql`(CASE WHEN ${athlete}.is_banned THEN ${MIN_SCORE}::int ELSE GREATEST(${MIN_SCORE}::int, LEAST(${MAX_SCORE}::int,
    ${TRUST_BASE_SCORE}::int
    + ${ENTRY_POINTS}::int * LEAST(${entries}, ${ENTRY_CAP}::int)
    + ${RESULT_POINTS}::int * LEAST(${results}, ${RESULT_CAP}::int)
    + ${SPONSORSHIP_POINTS}::int * LEAST(${sponsorships}, ${SPONSORSHIP_CAP}::int)
    - ${STRIKE_PENALTY}::int * ${strikes})) END)`;
}

function needsRawSort(sort: AthleteSearchSort): boolean {
  return sort === 'soonest' || sort === 'trust' || sort === 'finish';
}

function usesRawPath(query: SearchQuery): boolean {
  return needsRawSort(query.sort) || query.filters.trustBand != null;
}

@Injectable()
export class AthleteSearchDb {
  constructor(private readonly prisma: PrismaService) {}

  async searchAthletes(query: SearchQuery): Promise<AthleteSearchRecord[]> {
    if (usesRawPath(query)) {
      return this.searchByRawSort(query);
    }

    const rows = await this.prisma.athlete.findMany({
      where: athleteSearchWhere(query.filters, query.after),
      orderBy:
        query.sort === 'name'
          ? [{ name: query.dir }, { id: query.dir }]
          : [{ lifetimeSponsorshipCents: query.dir }, { id: query.dir }],
      take: query.take,
      select: this.recordSelect(query.filters.now),
    });

    return rows.map((row) => this.toRecord(row, NO_EXTRAS));
  }

  // Prisma cannot order or filter by a relation aggregate, so trust/finish sorts and any trustBand filter page ids with raw SQL, then hydrate through Prisma.
  private async searchByRawSort(query: SearchQuery): Promise<AthleteSearchRecord[]> {
    const ordered = await this.prisma.$queryRaw<RawRow[]>(this.rawSortSql(query));

    if (ordered.length === 0) {
      return [];
    }

    const rows = await this.prisma.athlete.findMany({
      where: { id: { in: ordered.map((row) => row.id) } },
      select: this.recordSelect(query.filters.now),
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    const records: AthleteSearchRecord[] = [];

    for (const entry of ordered) {
      const row = byId.get(entry.id);

      if (row != null) {
        records.push(this.toRecord(row, this.rawExtras(query.sort, entry.sort_value)));
      }
    }

    return records;
  }

  private rawExtras(sort: AthleteSearchSort, value: RawSortValue): RawExtras {
    if (sort === 'name' || sort === 'sponsored') {
      return NO_EXTRAS;
    }

    if (sort === 'soonest') {
      return { ...NO_EXTRAS, nextRaceDate: value instanceof Date ? value : null };
    }

    if (sort === 'trust') {
      return { ...NO_EXTRAS, trustScore: typeof value === 'number' ? value : null };
    }

    return { ...NO_EXTRAS, finishTimeSeconds: typeof value === 'number' ? value : null };
  }

  private rawSortSql(query: SearchQuery): Prisma.Sql {
    const { filters, sort } = query;
    const direction = query.dir === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    const { value, join } = this.rawSortSource(sort, filters);

    return Prisma.sql`
      SELECT ranked.id AS id, ranked.sort_value AS sort_value
      FROM (
        SELECT a.id AS id, ${value} AS sort_value
        FROM athletes a
        ${join}
        WHERE a.is_banned = false
          AND EXISTS (SELECT 1 FROM race_entries re WHERE ${this.entryPredicate(filters)})
          ${this.termPredicate(filters)}
          ${this.trustPredicate(filters)}
          ${this.countryPredicate(filters)}
      ) ranked
      ${this.rawKeyset(query)}
      ORDER BY (ranked.sort_value IS NULL) ASC, ranked.sort_value ${direction}, ranked.id ${direction}
      LIMIT ${query.take}`;
  }

  private rawSortSource(sort: AthleteSearchSort, filters: SearchFilters): { value: Prisma.Sql; join: Prisma.Sql } {
    if (sort === 'name') {
      return { value: Prisma.sql`a.name`, join: Prisma.empty };
    }

    if (sort === 'sponsored') {
      return { value: Prisma.sql`a.lifetime_sponsorship_cents`, join: Prisma.empty };
    }

    if (sort === 'trust') {
      return { value: trustScoreSql(Prisma.sql`a`), join: Prisma.empty };
    }

    if (sort === 'finish') {
      return {
        value: Prisma.sql`finished.finish_time_seconds`,
        join: Prisma.sql`LEFT JOIN (
          SELECT fe.athlete_id AS athlete_id, MIN(fr.finish_time_seconds) AS finish_time_seconds
          FROM race_entries fe
          JOIN race_results fr ON fr.race_entry_id = fe.id
          WHERE fe.race_id = ${filters.raceId}::text
            AND fe.verification_status::text = ${PUBLIC_ENTRY_BASE.verificationStatus}
            AND fr.status::text = 'VERIFIED'
          GROUP BY fe.athlete_id
        ) finished ON finished.athlete_id = a.id`,
      };
    }

    return {
      value: Prisma.sql`upcoming.next_race`,
      join: Prisma.sql`LEFT JOIN (
        SELECT athlete_id, MIN(race_date) AS next_race
        FROM race_entries
        WHERE verification_status::text = 'VERIFIED' AND race_date >= ${filters.now}::timestamptz
        GROUP BY athlete_id
      ) upcoming ON upcoming.athlete_id = a.id`,
    };
  }

  private entryPredicate(filters: SearchFilters): Prisma.Sql {
    const clauses: Prisma.Sql[] = [
      Prisma.sql`re.athlete_id = a.id`,
      Prisma.sql`re.verification_status::text = ${PUBLIC_ENTRY_BASE.verificationStatus}`,
    ];

    if (filters.raceId != null) {
      clauses.push(Prisma.sql`re.race_id = ${filters.raceId}`);
    }

    if (filters.division != null) {
      clauses.push(Prisma.sql`re.division::text = ${filters.division}`);
    }

    if (filters.gender != null) {
      clauses.push(Prisma.sql`re.division::text IN (${Prisma.join(divisionsForGender(filters.gender))})`);
    }

    if (filters.raceWithinDays != null) {
      clauses.push(
        Prisma.sql`re.race_date >= ${filters.now}::timestamptz AND re.race_date <= ${raceWindowEnd(filters.now, filters.raceWithinDays)}::timestamptz`,
      );
    }

    if (filters.openOnly) {
      clauses.push(
        Prisma.sql`EXISTS (SELECT 1 FROM auctions au WHERE au.race_entry_id = re.id AND au.status::text = 'OPEN' AND au.close_at > ${filters.now}::timestamptz)`,
      );
    }

    return Prisma.join(clauses, ' AND ');
  }

  private termPredicate(filters: SearchFilters): Prisma.Sql {
    if (filters.term == null) {
      return Prisma.empty;
    }

    const clauses = filters.term.tokens.map(
      (token) => Prisma.sql`(a.name ILIKE ${`${token}%`} OR a.name ILIKE ${`% ${token}%`})`,
    );

    return Prisma.sql`AND ${Prisma.join(clauses, ' AND ')}`;
  }

  private trustPredicate(filters: SearchFilters): Prisma.Sql {
    if (filters.trustBand == null) {
      return Prisma.empty;
    }

    const { min, max } = TRUST_BAND_RANGES[filters.trustBand];

    return Prisma.sql`AND ${trustScoreSql(Prisma.sql`a`)} BETWEEN ${min}::int AND ${max}::int`;
  }

  private countryPredicate(filters: SearchFilters): Prisma.Sql {
    if (filters.country == null) {
      return Prisma.empty;
    }

    return Prisma.sql`AND a.country_public = true AND a.country = ${filters.country}`;
  }

  private rawKeyset(query: SearchQuery): Prisma.Sql {
    const { after, sort } = query;

    if (after == null) {
      return Prisma.empty;
    }

    const operator = query.dir === 'asc' ? Prisma.sql`>` : Prisma.sql`<`;

    if (after.value == null) {
      return Prisma.sql`WHERE ranked.sort_value IS NULL AND ranked.id ${operator} ${after.id}`;
    }

    const value = this.keysetValue(sort, after.value);

    return Prisma.sql`WHERE (
      ranked.sort_value IS NULL
      OR ranked.sort_value ${operator} ${value}
      OR (ranked.sort_value = ${value} AND ranked.id ${operator} ${after.id})
    )`;
  }

  private keysetValue(sort: AthleteSearchSort, value: string | number): Prisma.Sql {
    if (sort === 'soonest') {
      return Prisma.sql`${new Date(String(value))}::timestamptz`;
    }

    if (sort === 'name') {
      return Prisma.sql`${String(value)}::text`;
    }

    return Prisma.sql`${value}::int`;
  }

  private recordSelect(now: Date): Prisma.AthleteSelect {
    return {
      id: true,
      name: true,
      country: true,
      countryPublic: true,
      lifetimeSponsorshipCents: true,
      _count: {
        select: { raceEntries: { where: { ...PUBLIC_ENTRY_BASE, raceDate: { gte: now } } } },
      },
      raceEntries: {
        where: { ...PUBLIC_ENTRY_BASE, auctions: { some: openAuctionWhere(now) } },
        take: 1,
        select: { id: true },
      },
    };
  }

  private toRecord(row: SearchRow, extras: RawExtras): AthleteSearchRecord {
    return {
      id: athleteId(row.id),
      name: row.name,
      country: publicCountry(row),
      lifetimeSponsorshipCents: cents(row.lifetimeSponsorshipCents),
      upcomingRaceCount: row._count.raceEntries,
      hasOpenAuctions: row.raceEntries.length > 0,
      ...extras,
    };
  }
}

type SearchRow = {
  id: string;
  name: string;
  country: string | null;
  countryPublic: boolean;
  lifetimeSponsorshipCents: number;
  _count: { raceEntries: number };
  raceEntries: { id: string }[];
};

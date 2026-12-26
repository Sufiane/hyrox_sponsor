import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AthleteSearchOrder, AthleteSearchSort } from '@hyrox-sponsor/shared/athlete-search';
import { athleteId, type AthleteId } from '../../common/ids';
import { cents, type Cents } from '../../common/money';
import { PrismaService } from '../../prisma/prisma.service';
import { PUBLIC_ENTRY_BASE } from '../../public-results/public-entry-where';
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
  lifetimeSponsorshipCents: Cents;
  upcomingRaceCount: number;
  hasOpenAuctions: boolean;
  nextRaceDate: Date | null;
};

export type SearchQuery = {
  filters: SearchFilters;
  after: SearchCursor | null;
  sort: AthleteSearchSort;
  order: AthleteSearchOrder;
  take: number;
};

type SoonestRow = { id: string; next_race: Date | null };

@Injectable()
export class AthleteSearchDb {
  constructor(private readonly prisma: PrismaService) {}

  async searchAthletes(query: SearchQuery): Promise<AthleteSearchRecord[]> {
    if (query.sort === 'soonest') {
      return this.searchBySoonest(query);
    }

    const rows = await this.prisma.athlete.findMany({
      where: athleteSearchWhere(query.filters, query.after),
      orderBy:
        query.sort === 'name'
          ? [{ name: query.order }, { id: query.order }]
          : [{ lifetimeSponsorshipCents: query.order }, { id: query.order }],
      take: query.take,
      select: this.recordSelect(query.filters.now),
    });

    return rows.map((row) => this.toRecord(row, null));
  }

  // Prisma cannot order by a relation MIN(), so soonest pages ids with raw SQL, then hydrates through Prisma.
  private async searchBySoonest(query: SearchQuery): Promise<AthleteSearchRecord[]> {
    const ordered = await this.prisma.$queryRaw<SoonestRow[]>(this.soonestSql(query));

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
        records.push(this.toRecord(row, entry.next_race));
      }
    }

    return records;
  }

  private soonestSql(query: SearchQuery): Prisma.Sql {
    const { filters } = query;
    const direction = query.order === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;

    return Prisma.sql`
      SELECT a.id AS id, upcoming.next_race AS next_race
      FROM athletes a
      LEFT JOIN (
        SELECT athlete_id, MIN(race_date) AS next_race
        FROM race_entries
        WHERE verification_status::text = 'VERIFIED' AND race_date >= ${filters.now}::timestamptz
        GROUP BY athlete_id
      ) upcoming ON upcoming.athlete_id = a.id
      WHERE a.is_banned = false
        AND EXISTS (SELECT 1 FROM race_entries re WHERE ${this.entryPredicate(filters)})
        ${this.termPredicate(filters)}
        ${this.soonestKeyset(query)}
      ORDER BY (upcoming.next_race IS NULL) ASC, upcoming.next_race ${direction}, a.id ${direction}
      LIMIT ${query.take}`;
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

  private soonestKeyset(query: SearchQuery): Prisma.Sql {
    const { after } = query;

    if (after == null) {
      return Prisma.empty;
    }

    const operator = query.order === 'asc' ? Prisma.sql`>` : Prisma.sql`<`;

    if (after.value == null) {
      return Prisma.sql`AND upcoming.next_race IS NULL AND a.id ${operator} ${after.id}`;
    }

    const date = new Date(String(after.value));

    return Prisma.sql`AND (
      upcoming.next_race IS NULL
      OR upcoming.next_race ${operator} ${date}::timestamptz
      OR (upcoming.next_race = ${date}::timestamptz AND a.id ${operator} ${after.id})
    )`;
  }

  private recordSelect(now: Date): Prisma.AthleteSelect {
    return {
      id: true,
      name: true,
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

  private toRecord(row: SearchRow, nextRaceDate: Date | null): AthleteSearchRecord {
    return {
      id: athleteId(row.id),
      name: row.name,
      lifetimeSponsorshipCents: cents(row.lifetimeSponsorshipCents),
      upcomingRaceCount: row._count.raceEntries,
      hasOpenAuctions: row.raceEntries.length > 0,
      nextRaceDate,
    };
  }
}

type SearchRow = {
  id: string;
  name: string;
  lifetimeSponsorshipCents: number;
  _count: { raceEntries: number };
  raceEntries: { id: string }[];
};

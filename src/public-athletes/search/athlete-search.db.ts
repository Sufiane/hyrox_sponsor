import { Injectable } from '@nestjs/common';
import type { AthleteSearchSort } from '@hyrox-sponsor/shared/athlete-search';
import { athleteId, type AthleteId } from '../../common/ids';
import { cents, type Cents } from '../../common/money';
import { PrismaService } from '../../prisma/prisma.service';
import { PUBLIC_ENTRY_BASE } from '../../public-results/public-entry-where';
import type { SearchCursor } from './athlete-search-cursor';
import { athleteSearchWhere, openAuctionWhere, type SearchFilters } from './athlete-search-where';

export type AthleteSearchRecord = {
  id: AthleteId;
  name: string;
  lifetimeSponsorshipCents: Cents;
  upcomingRaceCount: number;
  hasOpenAuctions: boolean;
};

export type SearchQuery = {
  filters: SearchFilters;
  after: SearchCursor | null;
  sort: AthleteSearchSort;
  take: number;
};

@Injectable()
export class AthleteSearchDb {
  constructor(private readonly prisma: PrismaService) {}

  async searchAthletes(query: SearchQuery): Promise<AthleteSearchRecord[]> {
    const rows = await this.prisma.athlete.findMany({
      where: athleteSearchWhere(query.filters, query.after),
      orderBy:
        query.sort === 'name'
          ? [{ name: 'asc' }, { id: 'asc' }]
          : [{ lifetimeSponsorshipCents: 'desc' }, { id: 'asc' }],
      take: query.take,
      select: {
        id: true,
        name: true,
        lifetimeSponsorshipCents: true,
        _count: {
          select: { raceEntries: { where: { ...PUBLIC_ENTRY_BASE, raceDate: { gte: query.filters.now } } } },
        },
        raceEntries: {
          where: { ...PUBLIC_ENTRY_BASE, auctions: { some: openAuctionWhere(query.filters.now) } },
          take: 1,
          select: { id: true },
        },
      },
    });

    return rows.map((row) => ({
      id: athleteId(row.id),
      name: row.name,
      lifetimeSponsorshipCents: cents(row.lifetimeSponsorshipCents),
      upcomingRaceCount: row._count.raceEntries,
      hasOpenAuctions: row.raceEntries.length > 0,
    }));
  }
}

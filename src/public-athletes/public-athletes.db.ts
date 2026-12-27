import { Injectable } from '@nestjs/common';
import type { CountryCode } from '../common/country-code';
import { auctionId, raceEntryId, raceId, type AthleteId, type RaceEntryId } from '../common/ids';
import { cents, type Cents } from '../common/money';
import { seconds } from '../common/seconds';
import { publicCountry } from '../athletes/public-country';
import { PrismaService } from '../prisma/prisma.service';
import {
  PUBLIC_ENTRY_BASE,
  PUBLIC_RESULT_STATUSES,
  type PublicResultStatus,
} from '../public-results/public-entry-where';
import type { PublicProfileEntry, PublicProfileResult } from './dto/public-athlete-profile-response';
import type { AuctionZoneRow } from './zone-state';

export type ProfileEntryRecord = Omit<PublicProfileEntry, 'zones'> & {
  raceEntryId: RaceEntryId;
  auctions: AuctionZoneRow[] | null;
};

export type ProfileRecord = {
  name: string;
  country: CountryCode | null;
  lifetimeSponsorshipCents: Cents;
  entries: ProfileEntryRecord[];
};

type ResultRow = { status: string; finishTimeSeconds: number } | null;

function isPublicStatus(status: string): status is PublicResultStatus {
  return (PUBLIC_RESULT_STATUSES as readonly string[]).includes(status);
}

function toResult(row: ResultRow): PublicProfileResult | null {
  if (row == null || !isPublicStatus(row.status)) {
    return null;
  }

  return { finishTimeSeconds: seconds(row.finishTimeSeconds), verified: row.status === 'VERIFIED' };
}

@Injectable()
export class PublicAthletesDb {
  constructor(private readonly prisma: PrismaService) {}

  async findProfile(id: AthleteId, entryLimit: number, now: Date): Promise<ProfileRecord | null> {
    const athlete = await this.prisma.athlete.findUnique({
      where: { id },
      select: { name: true, country: true, countryPublic: true, isBanned: true, lifetimeSponsorshipCents: true },
    });

    if (!athlete || athlete.isBanned) {
      return null;
    }

    const entries = await this.prisma.raceEntry.findMany({
      where: { ...PUBLIC_ENTRY_BASE, athleteId: id },
      orderBy: [{ race: { date: 'desc' } }, { id: 'desc' }],
      take: entryLimit,
      select: {
        id: true,
        raceId: true,
        division: true,
        race: { select: { name: true, location: true, date: true, timezone: true } },
        raceResult: { select: { status: true, finishTimeSeconds: true } },
      },
    });

    const flagged = entries.map((entry) => ({ entry, isUpcoming: entry.race.date > now }));
    const upcomingIds = flagged.filter((item) => item.isUpcoming).map((item) => raceEntryId(item.entry.id));
    const auctions =
      upcomingIds.length > 0 ? await this.findAuctionRows(upcomingIds) : new Map<RaceEntryId, AuctionZoneRow[]>();

    return {
      name: athlete.name,
      country: publicCountry(athlete),
      lifetimeSponsorshipCents: cents(athlete.lifetimeSponsorshipCents),
      entries: flagged.map(({ entry, isUpcoming }) => ({
        raceEntryId: raceEntryId(entry.id),
        raceId: raceId(entry.raceId),
        raceName: entry.race.name,
        location: entry.race.location,
        date: entry.race.date,
        timezone: entry.race.timezone,
        division: entry.division,
        result: toResult(entry.raceResult),
        auctions: isUpcoming ? (auctions.get(raceEntryId(entry.id)) ?? []) : null,
      })),
    };
  }

  private async findAuctionRows(raceEntryIds: RaceEntryId[]): Promise<Map<RaceEntryId, AuctionZoneRow[]>> {
    const rows = await this.prisma.auction.findMany({
      where: { raceEntryId: { in: raceEntryIds } },
      select: { id: true, raceEntryId: true, zone: true, status: true, outcome: true, currentLeadingBidId: true },
    });
    const byEntry = new Map<RaceEntryId, AuctionZoneRow[]>();

    for (const row of rows) {
      const entryId = raceEntryId(row.raceEntryId);
      const zoneRows = byEntry.get(entryId) ?? [];

      zoneRows.push({
        auctionId: auctionId(row.id),
        zone: row.zone,
        status: row.status,
        outcome: row.outcome,
        hasLeader: row.currentLeadingBidId != null,
      });
      byEntry.set(entryId, zoneRows);
    }

    return byEntry;
  }
}

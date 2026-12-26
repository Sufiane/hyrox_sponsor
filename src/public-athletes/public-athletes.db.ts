import { Injectable } from '@nestjs/common';
import type { CountryCode } from '../common/country-code';
import { raceId, type AthleteId } from '../common/ids';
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

export type ProfileEntryRecord = PublicProfileEntry;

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

  async findProfile(id: AthleteId, entryLimit: number): Promise<ProfileRecord | null> {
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
        raceId: true,
        division: true,
        race: { select: { name: true, location: true, date: true, timezone: true } },
        raceResult: { select: { status: true, finishTimeSeconds: true } },
      },
    });

    return {
      name: athlete.name,
      country: publicCountry(athlete),
      lifetimeSponsorshipCents: cents(athlete.lifetimeSponsorshipCents),
      entries: entries.map((entry) => ({
        raceId: raceId(entry.raceId),
        raceName: entry.race.name,
        location: entry.race.location,
        date: entry.race.date,
        timezone: entry.race.timezone,
        division: entry.division,
        result: toResult(entry.raceResult),
      })),
    };
  }
}

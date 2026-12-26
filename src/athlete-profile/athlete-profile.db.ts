import { Injectable } from '@nestjs/common';
import { findCountryCode, type CountryCode } from '../common/country-code';
import type { AthleteId } from '../common/ids';
import { PrismaService } from '../prisma/prisma.service';
import type { AthleteProfileResponse } from './dto/athlete-profile-response';

export type AthleteProfileSettingsRecord = AthleteProfileResponse;

@Injectable()
export class AthleteProfileDb {
  constructor(private readonly prisma: PrismaService) {}

  async findSettings(id: AthleteId): Promise<AthleteProfileSettingsRecord | null> {
    const row = await this.prisma.athlete.findUnique({
      where: { id },
      select: { country: true, countryPublic: true },
    });

    if (row == null) {
      return null;
    }

    return { country: findCountryCode(row.country), countryPublic: row.countryPublic };
  }

  async updateSettings(
    id: AthleteId,
    data: { country: CountryCode | null; countryPublic: boolean },
  ): Promise<AthleteProfileSettingsRecord | null> {
    const result = await this.prisma.athlete.updateMany({
      where: { id },
      data: { country: data.country, countryPublic: data.countryPublic },
    });

    if (result.count === 0) {
      return null;
    }

    return this.findSettings(id);
  }
}

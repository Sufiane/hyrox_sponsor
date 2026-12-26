import { Injectable, Logger } from '@nestjs/common';
import { countryCode, type CountryCode } from '../common/country-code';
import { InvalidValueError, NotFoundError } from '../common/domain-error';
import type { AthleteId } from '../common/ids';
import { AthleteProfileDb } from './athlete-profile.db';
import type { AthleteProfileResponse } from './dto/athlete-profile-response';
import type { UpdateAthleteProfileDto } from './dto/update-athlete-profile.dto';

@Injectable()
export class AthleteProfileService {
  private readonly logger = new Logger(AthleteProfileService.name);

  constructor(private readonly db: AthleteProfileDb) {}

  async get(id: AthleteId): Promise<AthleteProfileResponse> {
    const settings = await this.db.findSettings(id);

    if (settings == null) {
      return this.notFound(id);
    }

    return settings;
  }

  async update(id: AthleteId, dto: UpdateAthleteProfileDto): Promise<AthleteProfileResponse> {
    if (dto.country === undefined && dto.countryPublic === undefined) {
      this.logger.warn(`Athlete ${id} sent an empty profile update`);

      throw new InvalidValueError('profile_update_empty');
    }

    const requestedCountry = dto.country == null ? dto.country : countryCode(dto.country);
    const current = await this.get(id);
    const country = requestedCountry === undefined ? current.country : requestedCountry;
    const countryPublic = dto.countryPublic ?? (country == null ? false : current.countryPublic);

    this.assertPublicHasCountry(id, country, countryPublic);

    const updated = await this.db.updateSettings(id, { country, countryPublic });

    if (updated == null) {
      return this.notFound(id);
    }

    return updated;
  }

  private assertPublicHasCountry(id: AthleteId, country: CountryCode | null, countryPublic: boolean): void {
    if (countryPublic && country == null) {
      this.logger.warn(`Athlete ${id} tried to make a missing country public`);

      throw new InvalidValueError('country_required_for_public');
    }
  }

  private notFound(id: AthleteId): never {
    this.logger.warn(`Athlete ${id} not found while handling profile settings`);

    throw new NotFoundError('athlete_not_found');
  }
}

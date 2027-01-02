import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { CountryCode } from '../common/country-code';
import type { IanaTimezone } from '../common/iana-timezone';
import type { RaceId } from '../common/ids';
import type { RaceDivisionCode } from './race-division';
import { raceNameKey } from './race-name-key';
import type { RaceResultSourceCode } from './race-result-source';
import { StaffRaceDb, type UpdateRaceData } from './staff-race.db';

type StaffRaceRecord = NonNullable<Awaited<ReturnType<StaffRaceDb['findById']>>>;

export interface CreateRaceInput {
  name: string;
  date: Date;
  timezone: IanaTimezone;
  location: string;
  venue: string;
  country: CountryCode;
  divisions: RaceDivisionCode[];
  resultSource?: RaceResultSourceCode;
}

export type UpdateRaceInput = Partial<CreateRaceInput>;

@Injectable()
export class StaffRaceService {
  private readonly logger = new Logger(StaffRaceService.name);

  constructor(private readonly db: StaffRaceDb) {}

  list(includeArchived: boolean): Promise<StaffRaceRecord[]> {
    return this.db.list(includeArchived);
  }

  getById(id: RaceId): Promise<StaffRaceRecord> {
    return this.findOrThrow(id);
  }

  async create(input: CreateRaceInput): Promise<StaffRaceRecord> {
    const race = await this.db.create({ ...input, nameKey: raceNameKey(input.name) });

    if (!race) {
      this.logger.warn(`Race create rejected as duplicate name=${input.name} date=${input.date.toISOString()}`);

      throw new ConflictException('race_duplicate');
    }

    return race;
  }

  async update(id: RaceId, input: UpdateRaceInput): Promise<StaffRaceRecord> {
    const current = await this.findOrThrow(id);

    if (current.archivedAt !== null) {
      this.logger.warn(`Race ${id} update rejected: archived`);

      throw new ConflictException('race_archived');
    }

    await this.assertIdentityEditable(id, current, input);

    await this.assertDivisionsCoverEntries(id, input.divisions);

    const race = await this.db.update(id, this.toUpdateData(input));

    if (!race) {
      this.logger.warn(`Race ${id} update rejected as duplicate`);

      throw new ConflictException('race_duplicate');
    }

    return race;
  }

  async archive(id: RaceId): Promise<void> {
    const current = await this.findOrThrow(id);

    if (current.archivedAt !== null) {
      this.logger.warn(`Race ${id} already archived`);

      throw new ConflictException('race_already_archived');
    }

    await this.db.setArchivedAt(id, new Date());
  }

  async unarchive(id: RaceId): Promise<void> {
    const current = await this.findOrThrow(id);

    if (current.archivedAt === null) {
      this.logger.warn(`Race ${id} is not archived`);

      throw new ConflictException('race_not_archived');
    }

    await this.db.setArchivedAt(id, null);
  }

  private async findOrThrow(id: RaceId): Promise<StaffRaceRecord> {
    const race = await this.db.findById(id);

    if (!race) {
      this.logger.warn(`Race ${id} not found`);

      throw new NotFoundException('race_not_found');
    }

    return race;
  }

  private async assertIdentityEditable(id: RaceId, current: StaffRaceRecord, input: UpdateRaceInput): Promise<void> {
    const changesIdentity =
      (input.name !== undefined && input.name !== current.name) ||
      (input.date !== undefined && input.date.getTime() !== current.date.getTime()) ||
      (input.timezone !== undefined && input.timezone !== current.timezone);

    if (!changesIdentity) {
      return;
    }

    const entries = await this.db.countEntries(id);

    if (entries > 0) {
      this.logger.warn(`Race ${id} identity edit rejected: ${entries} entries exist`);

      throw new ConflictException('race_has_entries');
    }
  }

  private async assertDivisionsCoverEntries(id: RaceId, divisions: RaceDivisionCode[] | undefined): Promise<void> {
    if (divisions === undefined) {
      return;
    }

    const orphaned = await this.db.countEntriesOutsideDivisions(id, divisions);

    if (orphaned > 0) {
      this.logger.warn(`Race ${id} division edit rejected: ${orphaned} entries use removed divisions`);

      throw new ConflictException('race_division_in_use');
    }
  }

  private toUpdateData(input: UpdateRaceInput): UpdateRaceData {
    const { name, ...rest } = input;

    if (name === undefined) {
      return rest;
    }

    return { ...rest, name, nameKey: raceNameKey(name) };
  }
}

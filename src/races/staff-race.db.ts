import { Injectable } from '@nestjs/common';
import type { Prisma, Race } from '@prisma/client';
import type { RaceId } from '../common/ids';
import { UNIQUE_VIOLATION } from '../common/prisma-error-codes';
import type { RaceDivisionCode } from './race-division';
import { PrismaService } from '../prisma/prisma.service';

export type CreateRaceData = Prisma.RaceUncheckedCreateInput;
export type UpdateRaceData = Prisma.RaceUncheckedUpdateInput;

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === UNIQUE_VIOLATION;
}

@Injectable()
export class StaffRaceDb {
  constructor(private readonly prisma: PrismaService) {}

  list(includeArchived: boolean): Promise<Race[]> {
    return this.prisma.race.findMany({
      where: includeArchived ? {} : { archivedAt: null },
      orderBy: [{ date: 'desc' }, { id: 'asc' }],
    });
  }

  findById(id: RaceId): Promise<Race | null> {
    return this.prisma.race.findUnique({ where: { id } });
  }

  countEntries(id: RaceId): Promise<number> {
    return this.prisma.raceEntry.count({ where: { raceId: id } });
  }

  countEntriesOutsideDivisions(id: RaceId, divisions: RaceDivisionCode[]): Promise<number> {
    return this.prisma.raceEntry.count({ where: { raceId: id, division: { notIn: divisions } } });
  }

  async create(data: CreateRaceData): Promise<Race | null> {
    try {
      return await this.prisma.race.create({ data });
    } catch (error) {
      if (isUniqueViolation(error)) {
        return null;
      }

      throw error;
    }
  }

  async update(id: RaceId, data: UpdateRaceData): Promise<Race | null> {
    try {
      return await this.prisma.race.update({ where: { id }, data });
    } catch (error) {
      if (isUniqueViolation(error)) {
        return null;
      }

      throw error;
    }
  }

  async setArchivedAt(id: RaceId, archivedAt: Date | null): Promise<void> {
    await this.prisma.race.update({ where: { id }, data: { archivedAt } });
  }
}

import { UnauthorizedException } from '@nestjs/common';
import { GUARDS_METADATA, HEADERS_METADATA } from '@nestjs/common/constants';
import type { AthleteExportJson } from '@hyrox-sponsor/shared/data-export';
import type { Response } from 'express';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { AthleteId } from '../common/ids';
import { AthleteExportController } from './athlete-export.controller';
import { AthleteExportService } from './athlete-export.service';

type HeaderMetadata = { name: string; value: string }[];

describe('AthleteExportController', () => {
  const athleteId = 'athlete-1' as AthleteId;
  const json = { schemaVersion: 1, exportedAt: '2027-01-01T23:59:59.000Z' } as AthleteExportJson;
  let service: DeepMockProxy<AthleteExportService>;
  let controller: AthleteExportController;

  beforeEach(() => {
    service = mockDeep<AthleteExportService>();
    controller = new AthleteExportController(service);
  });

  it('is guarded by JwtAuthGuard', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, AthleteExportController)).toEqual([JwtAuthGuard]);
  });

  it('is throttled to 3 per minute', () => {
    const limit = Reflect.getMetadata('THROTTLER:LIMITdefault', AthleteExportController.prototype.export) as number;
    const ttl = Reflect.getMetadata('THROTTLER:TTLdefault', AthleteExportController.prototype.export) as number;

    expect(limit).toBe(3);
    expect(ttl).toBe(60_000);
  });

  it('sets Cache-Control no-store', () => {
    const headers = Reflect.getMetadata(HEADERS_METADATA, AthleteExportController.prototype.export) as HeaderMetadata;

    expect(headers).toContainEqual({ name: 'Cache-Control', value: 'no-store' });
  });

  describe('when the athlete id is undefined', () => {
    it('throws UnauthorizedException', async () => {
      const response = mockDeep<Response>();

      await expect(controller.export(undefined, response)).rejects.toThrow(UnauthorizedException);
      expect(service.export).not.toHaveBeenCalled();
    });
  });

  describe('when called', () => {
    let response: DeepMockProxy<Response>;

    beforeEach(() => {
      response = mockDeep<Response>();
      service.export.mockResolvedValue(json);
    });

    it('returns the export for the token athlete', async () => {
      await expect(controller.export(athleteId, response)).resolves.toBe(json);
      expect(service.export).toHaveBeenCalledWith(athleteId);
    });

    it('sets an attachment filename with the UTC export date', async () => {
      await controller.export(athleteId, response);

      expect(response.setHeader).toHaveBeenCalledWith(
        'Content-Disposition',
        'attachment; filename="hyrox-athlete-export-2027-01-01.json"',
      );
    });
  });
});

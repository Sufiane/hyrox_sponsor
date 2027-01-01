import { HEADERS_METADATA } from '@nestjs/common/constants';
import type { BidderExportJson } from '@hyrox-sponsor/shared/data-export';
import type { Response } from 'express';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { BidderExportController } from './bidder-export.controller';
import { BidderExportService } from './bidder-export.service';

type HeaderMetadata = { name: string; value: string }[];

describe('BidderExportController', () => {
  const json = { schemaVersion: 1, exportedAt: '2027-01-01T23:59:59.000Z' } as BidderExportJson;
  let service: DeepMockProxy<BidderExportService>;
  let response: DeepMockProxy<Response>;
  let controller: BidderExportController;

  beforeEach(() => {
    service = mockDeep<BidderExportService>();
    response = mockDeep<Response>();
    controller = new BidderExportController(service);
    service.export.mockResolvedValue(json);
  });

  it('is throttled to 3 per minute', () => {
    const limit = Reflect.getMetadata('THROTTLER:LIMITdefault', BidderExportController.prototype.export) as number;
    const ttl = Reflect.getMetadata('THROTTLER:TTLdefault', BidderExportController.prototype.export) as number;

    expect(limit).toBe(3);
    expect(ttl).toBe(60_000);
  });

  it('sets Cache-Control no-store', () => {
    const headers = Reflect.getMetadata(HEADERS_METADATA, BidderExportController.prototype.export) as HeaderMetadata;

    expect(headers).toContainEqual({ name: 'Cache-Control', value: 'no-store' });
  });

  describe('when called with a token header', () => {
    it('passes the raw token to the service and returns the export', async () => {
      await expect(controller.export('raw-token', response)).resolves.toBe(json);
      expect(service.export).toHaveBeenCalledWith('raw-token');
    });

    it('sets an attachment filename with the UTC export date', async () => {
      await controller.export('raw-token', response);

      expect(response.setHeader).toHaveBeenCalledWith(
        'Content-Disposition',
        'attachment; filename="hyrox-bidder-export-2027-01-01.json"',
      );
    });
  });

  describe('when called without a token header', () => {
    it('passes undefined to the service', async () => {
      await controller.export(undefined, response);

      expect(service.export).toHaveBeenCalledWith(undefined);
    });
  });
});

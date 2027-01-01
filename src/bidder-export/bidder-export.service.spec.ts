import { Logger } from '@nestjs/common';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { NotFoundError, UnauthorizedError } from '../common/domain-error';
import type { BidderId } from '../common/ids';
import { BidderAuthenticator } from '../bidder-portal/bidder-authenticator';
import { BidderExportDb, type BidderExportRecord } from './bidder-export.db';
import { BidderExportService } from './bidder-export.service';

const record: BidderExportRecord = {
  email: 'bidder@example.com',
  cardBrand: null,
  cardLast4: null,
  createdAt: new Date('2026-12-01T09:00:00.000Z'),
  bids: [],
  disputes: [],
};

describe('BidderExportService', () => {
  const id = 'bidder-1' as BidderId;
  let db: DeepMockProxy<BidderExportDb>;
  let authenticator: DeepMockProxy<BidderAuthenticator>;
  let warn: ReturnType<typeof vi.spyOn>;
  let service: BidderExportService;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    db = mockDeep<BidderExportDb>();
    authenticator = mockDeep<BidderAuthenticator>();
    service = new BidderExportService(db, authenticator);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when the token is valid and the bidder exists', () => {
    beforeEach(() => {
      authenticator.authenticate.mockResolvedValue(id);
      db.load.mockResolvedValue(record);
    });

    it('authenticates the raw token and loads that bidder', async () => {
      await service.export('raw-token');

      expect(authenticator.authenticate).toHaveBeenCalledWith('raw-token');
      expect(db.load).toHaveBeenCalledWith(id);
    });

    it('returns the mapped export', async () => {
      const json = await service.export('raw-token');

      expect(json.profile.email).toBe('bidder@example.com');
      expect(json.schemaVersion).toBe(1);
    });
  });

  describe('when the token is missing', () => {
    it('propagates bidder_token_required without loading', async () => {
      authenticator.authenticate.mockRejectedValue(new UnauthorizedError('bidder_token_required'));

      await expect(service.export(undefined)).rejects.toThrow('bidder_token_required');
      expect(db.load).not.toHaveBeenCalled();
    });
  });

  describe('when the bidder row vanished', () => {
    beforeEach(() => {
      authenticator.authenticate.mockResolvedValue(id);
      db.load.mockResolvedValue(null);
    });

    it('throws bidder_not_found', async () => {
      const result = service.export('raw-token');

      await expect(result).rejects.toThrow(NotFoundError);
      await expect(result).rejects.toThrow('bidder_not_found');
    });

    it('warns with the bidder id', async () => {
      await service.export('raw-token').catch(() => undefined);

      expect(warn).toHaveBeenCalledWith(expect.stringContaining('bidder-1'));
    });
  });
});

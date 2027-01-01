import { BadGatewayException, Logger } from '@nestjs/common';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { NotFoundError } from '../common/domain-error';
import type { AthleteId } from '../common/ids';
import { DocumentStorage, type StorageKey } from '../storage/document-storage';
import { AthleteExportDb, type AthleteExportRecord } from './athlete-export.db';
import { AthleteExportService } from './athlete-export.service';

const DOCUMENT = 'race-entries/abc/11111111-1111-1111-1111-111111111111.pdf' as StorageKey;
const PHOTO = 'race-results/abc/22222222-2222-2222-2222-222222222222.jpg' as StorageKey;

function recordWithDocument(): AthleteExportRecord {
  return {
    id: 'athlete-1',
    name: 'Sam',
    email: 'sam@example.com',
    country: null,
    countryPublic: false,
    isAdult: true,
    adultAttestedAt: null,
    tosAcceptedAt: null,
    tosVersion: null,
    strikeCount: 0,
    isBanned: false,
    bannedAt: null,
    banReason: null,
    lifetimeSponsorshipCents: 0,
    createdAt: new Date('2026-12-01T09:00:00.000Z'),
    emailVerifiedAt: null,
    stripeConnectAccountId: null,
    stripeConnectDetailsSubmitted: false,
    stripeConnectPayoutsEnabled: false,
    zoneFloorPrices: [],
    strikes: [],
    raceEntries: [
      {
        id: 'entry-1',
        division: 'SINGLE_OPEN_MEN',
        bibNumber: null,
        verificationStatus: 'PENDING',
        verificationDocumentKey: DOCUMENT,
        verificationSubmittedAt: null,
        verifiedAt: null,
        verificationRejectionReason: null,
        createdAt: new Date('2026-12-02T09:00:00.000Z'),
        race: { name: 'Hyrox Chicago', date: new Date('2027-02-01T10:00:00.000Z'), location: 'Chicago' },
        raceResult: null,
        auctions: [],
      },
    ],
    storageKeys: [DOCUMENT, PHOTO],
  } as AthleteExportRecord;
}

describe('AthleteExportService', () => {
  const id = 'athlete-1' as AthleteId;
  let db: DeepMockProxy<AthleteExportDb>;
  let storage: DeepMockProxy<DocumentStorage>;
  let warn: ReturnType<typeof vi.spyOn>;
  let service: AthleteExportService;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    db = mockDeep<AthleteExportDb>();
    storage = mockDeep<DocumentStorage>();
    service = new AthleteExportService(db, storage);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when the athlete is missing', () => {
    beforeEach(() => {
      db.load.mockResolvedValue(null);
    });

    it('throws athlete_not_found', async () => {
      const result = service.export(id);

      await expect(result).rejects.toThrow(NotFoundError);
      await expect(result).rejects.toThrow('athlete_not_found');
    });

    it('warns with the athlete id', async () => {
      await service.export(id).catch(() => undefined);

      expect(warn).toHaveBeenCalledWith(expect.stringContaining('athlete-1'));
    });

    it('signs nothing', async () => {
      await service.export(id).catch(() => undefined);

      expect(storage.signedGetUrl).not.toHaveBeenCalled();
    });
  });

  describe('when entries have documents', () => {
    beforeEach(() => {
      db.load.mockResolvedValue(recordWithDocument());
      storage.signedGetUrl.mockImplementation(async (key) => `https://signed.example/${key}`);
    });

    it('signs each key once for 15 minutes', async () => {
      await service.export(id);

      expect(storage.signedGetUrl).toHaveBeenCalledTimes(2);
      expect(storage.signedGetUrl).toHaveBeenCalledWith(DOCUMENT, 900);
      expect(storage.signedGetUrl).toHaveBeenCalledWith(PHOTO, 900);
    });

    it('puts the signed url on the entry', async () => {
      const json = await service.export(id);

      expect(json.raceEntries[0].documentUrl).toBe(`https://signed.example/${DOCUMENT}`);
    });
  });

  describe('when a signed-url call fails', () => {
    beforeEach(() => {
      db.load.mockResolvedValue(recordWithDocument());
      storage.signedGetUrl.mockRejectedValue(new Error('s3 down'));
    });

    it('throws export_file_unavailable', async () => {
      const result = service.export(id);

      await expect(result).rejects.toThrow(BadGatewayException);
      await expect(result).rejects.toThrow('export_file_unavailable');
    });

    it('logs export_signed_url_failed with the athlete id', async () => {
      await service.export(id).catch(() => undefined);

      expect(warn).toHaveBeenCalledWith(expect.stringContaining('export_signed_url_failed athlete=athlete-1'));
    });
  });

  describe('when the export succeeds', () => {
    it('sets urlsExpireAt 15 minutes after exportedAt', async () => {
      db.load.mockResolvedValue(recordWithDocument());
      storage.signedGetUrl.mockResolvedValue('https://signed.example/x');

      const json = await service.export(id);

      expect(Date.parse(json.urlsExpireAt) - Date.parse(json.exportedAt)).toBe(900_000);
    });
  });
});

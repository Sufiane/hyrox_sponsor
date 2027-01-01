import type { AthleteExportJson } from '@hyrox-sponsor/shared/data-export';
import { BadGatewayException, Injectable, Logger } from '@nestjs/common';
import { NotFoundError } from '../common/domain-error';
import type { AthleteId } from '../common/ids';
import { DocumentStorage, type StorageKey } from '../storage/document-storage';
import { AthleteExportDb } from './athlete-export.db';
import { toAthleteExportJson } from './athlete-export.mapper';

const SIGNED_URL_TTL_SECONDS = 900;
const MILLISECONDS_PER_SECOND = 1000;

@Injectable()
export class AthleteExportService {
  private readonly logger = new Logger(AthleteExportService.name);

  constructor(
    private readonly db: AthleteExportDb,
    private readonly storage: DocumentStorage,
  ) {}

  async export(id: AthleteId): Promise<AthleteExportJson> {
    const record = await this.db.load(id);

    if (record == null) {
      this.logger.warn(`Athlete ${id} not found while exporting data`);

      throw new NotFoundError('athlete_not_found');
    }

    const documentUrls = await this.signAll(id, record.storageKeys);
    const exportedAt = new Date();
    const urlsExpireAt = new Date(exportedAt.getTime() + SIGNED_URL_TTL_SECONDS * MILLISECONDS_PER_SECOND);

    return toAthleteExportJson(record, { exportedAt, urlsExpireAt, documentUrls });
  }

  private async signAll(id: AthleteId, keys: StorageKey[]): Promise<Map<string, string>> {
    const urls = new Map<string, string>();
    const signed = await Promise.all(keys.map((key) => this.sign(id, key)));

    for (const url of signed) {
      urls.set(url.key, url.url);
    }

    return urls;
  }

  private async sign(id: AthleteId, key: StorageKey): Promise<{ key: string; url: string }> {
    try {
      return { key, url: await this.storage.signedGetUrl(key, SIGNED_URL_TTL_SECONDS) };
    } catch {
      this.logger.warn(`export_signed_url_failed athlete=${id} key=${key}`);

      throw new BadGatewayException('export_file_unavailable');
    }
  }
}

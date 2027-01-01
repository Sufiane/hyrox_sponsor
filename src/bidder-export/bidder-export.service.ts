import type { BidderExportJson } from '@hyrox-sponsor/shared/data-export';
import { Injectable, Logger } from '@nestjs/common';
import { BidderAuthenticator } from '../bidder-portal/bidder-authenticator';
import { NotFoundError } from '../common/domain-error';
import { BidderExportDb } from './bidder-export.db';
import { toBidderExportJson } from './bidder-export.mapper';

@Injectable()
export class BidderExportService {
  private readonly logger = new Logger(BidderExportService.name);

  constructor(
    private readonly db: BidderExportDb,
    private readonly authenticator: BidderAuthenticator,
  ) {}

  async export(rawToken: string | undefined): Promise<BidderExportJson> {
    const id = await this.authenticator.authenticate(rawToken);
    const record = await this.db.load(id);

    if (record == null) {
      this.logger.warn(`Bidder ${id} not found while exporting data`);

      throw new NotFoundError('bidder_not_found');
    }

    return toBidderExportJson(record, new Date());
  }
}

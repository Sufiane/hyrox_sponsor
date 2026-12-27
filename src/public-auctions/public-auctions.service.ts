import {
  PUBLIC_AUCTION_STATUS_FILTERS,
  PUBLIC_BID_HISTORY_LIMIT,
  type PublicAuctionStatusFilter,
} from '@hyrox-sponsor/shared/public-auction';
import { Injectable, Logger } from '@nestjs/common';
import { InvalidValueError, NotFoundError } from '../common/domain-error';
import type { AuctionId } from '../common/ids';
import { decodeAuctionCursor, encodeAuctionCursor, type AuctionCursor } from './auction-cursor';
import { assignBidderOrdinals, bidderLabel } from './bidder-label';
import type { ListPublicAuctionsQueryDto } from './dto/list-public-auctions-query.dto';
import type { AuctionDetailRecord, AuctionRecord } from './dto/public-auction-record';
import type { PublicAuctionDetail, PublicAuctionList, PublicBidHistoryItem } from './dto/public-auction-response';
import { publicStandingBid, toSummary } from './public-auction-mapper';
import { dirFor, statusesFor } from './public-auction-where';
import { PublicAuctionsDb } from './public-auctions.db';

@Injectable()
export class PublicAuctionsService {
  private readonly logger = new Logger(PublicAuctionsService.name);

  constructor(private readonly db: PublicAuctionsDb) {}

  async getDetail(id: AuctionId): Promise<PublicAuctionDetail> {
    const record = await this.db.findDetail(id);

    if (record == null) {
      this.logger.warn(`Public auction ${id} not found or its entry is not public`);

      throw new NotFoundError('auction_not_found');
    }

    const now = new Date();

    return {
      ...toSummary(record, record.bids.length, now),
      bids: this.historyOf(record),
      bidsTruncated: record.bids.length > PUBLIC_BID_HISTORY_LIMIT,
      serverNow: now,
    };
  }

  async list(query: ListPublicAuctionsQueryDto): Promise<PublicAuctionList> {
    const filter = this.parseStatus(query.status);
    const dir = dirFor(filter);
    const after = this.decodeCursor(query.cursor);
    const rows = await this.db.findPage({
      filters: {
        raceId: query.raceId ?? null,
        athleteId: query.athleteId ?? null,
        zone: query.zone ?? null,
        statuses: statusesFor(filter),
      },
      after,
      dir,
      take: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    const counts = await this.db.countVisibleBids(page.map((row) => row.id));
    const now = new Date();

    return {
      items: page.map((row) => toSummary(row, counts.get(row.id) ?? 0, now)),
      nextCursor: rows.length > query.limit ? this.nextCursor(page) : null,
      serverNow: now,
    };
  }

  private historyOf(record: AuctionDetailRecord): PublicBidHistoryItem[] {
    const ordinals = assignBidderOrdinals(record.bids);
    const leaderId = publicStandingBid(record)?.id ?? null;

    return record.bids
      .slice(-PUBLIC_BID_HISTORY_LIMIT)
      .reverse()
      .map((bid) => ({
        amountCents: bid.amountCents,
        placedAt: bid.placedAt,
        bidderLabel: bidderLabel(ordinals.get(bid.bidderId) ?? 0),
        leading: bid.id === leaderId,
      }));
  }

  private parseStatus(raw: string | undefined): PublicAuctionStatusFilter | null {
    if (raw === undefined) {
      return null;
    }

    const filter = PUBLIC_AUCTION_STATUS_FILTERS.find((candidate) => candidate === raw);

    if (filter === undefined) {
      this.logger.warn(`Public auction list rejected unknown status "${raw}"`);

      throw new InvalidValueError('auction_status_invalid');
    }

    return filter;
  }

  private decodeCursor(raw: string | undefined): AuctionCursor | null {
    if (raw === undefined) {
      return null;
    }

    try {
      return decodeAuctionCursor(raw);
    } catch (error) {
      this.logger.warn('Public auction list rejected an invalid cursor');

      throw error;
    }
  }

  private nextCursor(page: AuctionRecord[]): string {
    const last = page[page.length - 1];

    return encodeAuctionCursor({ closeAt: last.closeAt, id: last.id });
  }
}

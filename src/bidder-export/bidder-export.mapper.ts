import { DATA_EXPORT_SCHEMA_VERSION, type BidderExportJson } from '@hyrox-sponsor/shared/data-export';
import type { Prisma } from '@prisma/client';
import type { BidderExportRecord } from './bidder-export.db';

export const EXPORTED_BIDDER_FIELDS = [
  'email',
  'cardBrand',
  'cardLast4',
  'createdAt',
] as const satisfies readonly Prisma.BidderScalarFieldEnum[];

export const EXCLUDED_BIDDER_FIELDS = [
  'id',
  'stripeCustomerId',
  'defaultPaymentMethodId',
  'tokenVersion',
  'bannedAt',
  'banExpiresAt',
  'banReason',
  'updatedAt',
] as const satisfies readonly Prisma.BidderScalarFieldEnum[];

function iso(value: Date): string {
  return value.toISOString();
}

function isoOrNull(value: Date | null): string | null {
  if (value == null) {
    return null;
  }

  return iso(value);
}

export function toBidderExportJson(record: BidderExportRecord, exportedAt: Date): BidderExportJson {
  return {
    schemaVersion: DATA_EXPORT_SCHEMA_VERSION,
    exportedAt: iso(exportedAt),
    profile: {
      email: record.email,
      cardBrand: record.cardBrand,
      cardLast4: record.cardLast4,
      createdAt: iso(record.createdAt),
    },
    bids: record.bids.map((bid) => ({
      auctionId: bid.auction.id,
      zone: bid.auction.zone,
      athleteName: bid.auction.raceEntry.athlete.name,
      amountCents: bid.amountCents,
      placedAt: iso(bid.placedAt),
      status: bid.status,
    })),
    escrowTransactions: record.bids.flatMap((bid) =>
      bid.escrowTransactions.map((transaction) => ({
        auctionId: bid.auction.id,
        type: transaction.type,
        amountCents: transaction.amountCents,
        captureBefore: isoOrNull(transaction.captureBefore),
        createdAt: iso(transaction.createdAt),
      })),
    ),
    disputes: record.disputes.map((dispute) => ({
      id: dispute.id,
      auctionId: dispute.auctionId,
      reason: dispute.reason,
      status: dispute.status,
      resolutionNotes: dispute.resolutionNotes,
      createdAt: iso(dispute.createdAt),
      resolvedAt: isoOrNull(dispute.resolvedAt),
    })),
  };
}

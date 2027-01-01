import type {
  AthleteExportAuction,
  AthleteExportDispute,
  AthleteExportJson,
  AthleteExportRaceEntry,
  AthleteExportRaceResult,
} from '@hyrox-sponsor/shared/data-export';
import { DATA_EXPORT_SCHEMA_VERSION } from '@hyrox-sponsor/shared/data-export';
import type { Prisma } from '@prisma/client';
import type { AthleteExportRecord } from './athlete-export.db';

export const EXPORTED_ATHLETE_FIELDS = [
  'id',
  'name',
  'email',
  'country',
  'countryPublic',
  'isAdult',
  'adultAttestedAt',
  'tosAcceptedAt',
  'tosVersion',
  'strikeCount',
  'isBanned',
  'bannedAt',
  'banReason',
  'lifetimeSponsorshipCents',
  'createdAt',
  'emailVerifiedAt',
  'stripeConnectAccountId',
  'stripeConnectDetailsSubmitted',
  'stripeConnectPayoutsEnabled',
] as const satisfies readonly Prisma.AthleteScalarFieldEnum[];

export const EXCLUDED_ATHLETE_FIELDS = [
  'passwordHash',
  'stripeConnectRequirementsDue',
  'stripeConnectSyncedAt',
  'updatedAt',
] as const satisfies readonly Prisma.AthleteScalarFieldEnum[];

export type AthleteExportInput = { exportedAt: Date; urlsExpireAt: Date; documentUrls: ReadonlyMap<string, string> };

type EntryRow = AthleteExportRecord['raceEntries'][number];
type AuctionRow = EntryRow['auctions'][number];

function iso(value: Date): string {
  return value.toISOString();
}

function isoOrNull(value: Date | null): string | null {
  if (value == null) {
    return null;
  }

  return iso(value);
}

function urlFor(key: string | null | undefined, urls: ReadonlyMap<string, string>): string | null {
  if (key == null) {
    return null;
  }

  return urls.get(key) ?? null;
}

function toRaceEntry(entry: EntryRow, urls: ReadonlyMap<string, string>): AthleteExportRaceEntry {
  return {
    id: entry.id,
    raceName: entry.race.name,
    raceDate: iso(entry.race.date),
    raceLocation: entry.race.location,
    division: entry.division,
    bibNumber: entry.bibNumber,
    verificationStatus: entry.verificationStatus,
    verificationSubmittedAt: isoOrNull(entry.verificationSubmittedAt),
    verifiedAt: isoOrNull(entry.verifiedAt),
    verificationRejectionReason: entry.verificationRejectionReason,
    documentUrl: urlFor(entry.verificationDocumentKey, urls),
    createdAt: iso(entry.createdAt),
  };
}

function toRaceResults(entries: EntryRow[], urls: ReadonlyMap<string, string>): AthleteExportRaceResult[] {
  const results: AthleteExportRaceResult[] = [];

  for (const entry of entries) {
    const result = entry.raceResult;

    if (result != null) {
      results.push({
        raceEntryId: entry.id,
        finishTimeSeconds: result.finishTimeSeconds,
        status: result.status,
        proofUrl: result.proofUrl,
        proofPhotoUrl: urlFor(result.proofPhotoKey, urls),
        rejectionReason: result.rejectionReason,
        submittedAt: iso(result.submittedAt),
        reviewedAt: isoOrNull(result.reviewedAt),
      });
    }
  }

  return results;
}

function toAuction(auction: AuctionRow, entryId: string, urls: ReadonlyMap<string, string>): AthleteExportAuction {
  const proof = auction.sponsorshipProof;

  return {
    id: auction.id,
    raceEntryId: entryId,
    zone: auction.zone,
    floorPriceCents: auction.floorPriceCents,
    openAt: iso(auction.openAt),
    closeAt: iso(auction.closeAt),
    proofDeadlineAt: isoOrNull(auction.proofDeadlineAt),
    status: auction.status,
    outcome: auction.outcome,
    commissionCents: auction.commissionCents,
    processingFeeCents: auction.processingFeeCents,
    paidOutAt: isoOrNull(auction.paidOutAt),
    bids: auction.bids.map((bid) => ({
      amountCents: bid.amountCents,
      placedAt: iso(bid.placedAt),
      status: bid.status,
    })),
    sponsorshipProof:
      proof == null
        ? null
        : {
            mediaKind: proof.mediaKind,
            mediaUrl: urlFor(proof.mediaKey, urls),
            submittedAt: iso(proof.submittedAt),
            reviewStatus: proof.reviewStatus,
            rejectionReason: proof.rejectionReason,
            reviewedAt: isoOrNull(proof.reviewedAt),
          },
  };
}

function toDisputes(auction: AuctionRow): AthleteExportDispute[] {
  return auction.disputes.map((dispute) => ({
    id: dispute.id,
    auctionId: auction.id,
    reason: dispute.reason,
    status: dispute.status,
    resolutionNotes: dispute.resolutionNotes,
    createdAt: iso(dispute.createdAt),
    resolvedAt: isoOrNull(dispute.resolvedAt),
  }));
}

export function toAthleteExportJson(record: AthleteExportRecord, input: AthleteExportInput): AthleteExportJson {
  const urls = input.documentUrls;

  return {
    schemaVersion: DATA_EXPORT_SCHEMA_VERSION,
    exportedAt: iso(input.exportedAt),
    urlsExpireAt: iso(input.urlsExpireAt),
    profile: {
      id: record.id,
      name: record.name,
      email: record.email,
      country: record.country,
      countryPublic: record.countryPublic,
      isAdult: record.isAdult,
      adultAttestedAt: isoOrNull(record.adultAttestedAt),
      tosAcceptedAt: isoOrNull(record.tosAcceptedAt),
      tosVersion: record.tosVersion,
      strikeCount: record.strikeCount,
      isBanned: record.isBanned,
      bannedAt: isoOrNull(record.bannedAt),
      banReason: record.banReason,
      lifetimeSponsorshipCents: record.lifetimeSponsorshipCents,
      createdAt: iso(record.createdAt),
    },
    verificationState: {
      emailVerifiedAt: isoOrNull(record.emailVerifiedAt),
      stripeConnectAccountId: record.stripeConnectAccountId,
      stripeConnectDetailsSubmitted: record.stripeConnectDetailsSubmitted,
      stripeConnectPayoutsEnabled: record.stripeConnectPayoutsEnabled,
    },
    zoneFloorPrices: record.zoneFloorPrices.map((price) => ({
      zone: price.zone,
      floorPriceCents: price.floorPriceCents,
    })),
    raceEntries: record.raceEntries.map((entry) => toRaceEntry(entry, urls)),
    raceResults: toRaceResults(record.raceEntries, urls),
    auctions: record.raceEntries.flatMap((entry) =>
      entry.auctions.map((auction) => toAuction(auction, entry.id, urls)),
    ),
    disputes: record.raceEntries.flatMap((entry) => entry.auctions.flatMap((auction) => toDisputes(auction))),
    strikes: record.strikes.map((strike) => ({
      id: strike.id,
      reason: strike.reason,
      triggeringAuctionId: strike.triggeringAuctionId,
      excludedFromCount: strike.excludedFromCount,
      reversedAt: isoOrNull(strike.reversedAt),
      createdAt: iso(strike.createdAt),
    })),
  };
}

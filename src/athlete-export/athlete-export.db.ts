import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { DOCUMENT_KEY_PATTERN, documentKey } from '../common/document-key';
import type { AthleteId } from '../common/ids';
import { RESULT_PROOF_KEY_PATTERN, resultProofKey } from '../common/result-proof-key';
import { SPONSORSHIP_PROOF_KEY_PATTERN, sponsorshipProofKey } from '../common/sponsorship-proof-key';
import { PrismaService } from '../prisma/prisma.service';
import type { StorageKey } from '../storage/document-storage';

export const ATHLETE_EXPORT_SELECT = {
  id: true,
  name: true,
  email: true,
  country: true,
  countryPublic: true,
  isAdult: true,
  adultAttestedAt: true,
  tosAcceptedAt: true,
  tosVersion: true,
  strikeCount: true,
  isBanned: true,
  bannedAt: true,
  banReason: true,
  lifetimeSponsorshipCents: true,
  createdAt: true,
  emailVerifiedAt: true,
  stripeConnectAccountId: true,
  stripeConnectDetailsSubmitted: true,
  stripeConnectPayoutsEnabled: true,
  zoneFloorPrices: { orderBy: { zone: 'asc' }, select: { zone: true, floorPriceCents: true } },
  strikes: {
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      reason: true,
      triggeringAuctionId: true,
      excludedFromCount: true,
      reversedAt: true,
      createdAt: true,
    },
  },
  raceEntries: {
    orderBy: { raceDate: 'asc' },
    select: {
      id: true,
      division: true,
      bibNumber: true,
      verificationStatus: true,
      verificationDocumentKey: true,
      verificationSubmittedAt: true,
      verifiedAt: true,
      verificationRejectionReason: true,
      createdAt: true,
      race: { select: { name: true, date: true, location: true } },
      raceResult: {
        select: {
          finishTimeSeconds: true,
          proofPhotoKey: true,
          proofUrl: true,
          status: true,
          rejectionReason: true,
          submittedAt: true,
          reviewedAt: true,
        },
      },
      auctions: {
        orderBy: { openAt: 'asc' },
        select: {
          id: true,
          zone: true,
          floorPriceCents: true,
          openAt: true,
          closeAt: true,
          proofDeadlineAt: true,
          status: true,
          outcome: true,
          commissionCents: true,
          processingFeeCents: true,
          paidOutAt: true,
          bids: { orderBy: { placedAt: 'asc' }, select: { amountCents: true, placedAt: true, status: true } },
          sponsorshipProof: {
            select: {
              mediaKey: true,
              mediaKind: true,
              submittedAt: true,
              reviewStatus: true,
              rejectionReason: true,
              reviewedAt: true,
            },
          },
          disputes: {
            orderBy: { createdAt: 'asc' },
            select: { id: true, reason: true, status: true, resolutionNotes: true, createdAt: true, resolvedAt: true },
          },
        },
      },
    },
  },
} satisfies Prisma.AthleteSelect;

type AthleteExportRow = Prisma.AthleteGetPayload<{ select: typeof ATHLETE_EXPORT_SELECT }>;

export type AthleteExportRecord = AthleteExportRow & { storageKeys: StorageKey[] };

function collectStorageKeys(row: AthleteExportRow): StorageKey[] {
  const keys: StorageKey[] = [];

  for (const entry of row.raceEntries) {
    const document = entry.verificationDocumentKey;

    if (document != null && DOCUMENT_KEY_PATTERN.test(document)) {
      keys.push(documentKey(document));
    }

    const photo = entry.raceResult?.proofPhotoKey;

    if (photo != null && RESULT_PROOF_KEY_PATTERN.test(photo)) {
      keys.push(resultProofKey(photo));
    }

    for (const auction of entry.auctions) {
      const media = auction.sponsorshipProof?.mediaKey;

      if (media != null && SPONSORSHIP_PROOF_KEY_PATTERN.test(media)) {
        keys.push(sponsorshipProofKey(media));
      }
    }
  }

  return keys;
}

@Injectable()
export class AthleteExportDb {
  constructor(private readonly prisma: PrismaService) {}

  async load(id: AthleteId): Promise<AthleteExportRecord | null> {
    const row = await this.prisma.athlete.findUnique({ where: { id }, select: ATHLETE_EXPORT_SELECT });

    if (row == null) {
      return null;
    }

    return { ...row, storageKeys: collectStorageKeys(row) };
  }
}

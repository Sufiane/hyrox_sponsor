import { Injectable } from '@nestjs/common';
import { normalizeEmail, type NormalizedEmail } from '../../../common/email';
import { athleteId, raceEntryId, staffId, type AthleteId, type RaceEntryId, type StaffId } from '../../../common/ids';
import { addCents, cents, type Cents } from '../../../common/money';
import { stripeConnectAccountId, type StripeConnectAccountId } from '../../../common/stripe-ids';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  BLOCKED_ATHLETE,
  blockedApproved,
  STAFF_VISIBLE_ATHLETE,
} from '../notify-blocked-payouts/blocked-payout-filters';

export type StaffBlockedRow = {
  raceEntryId: RaceEntryId;
  raceName: string;
  athlete: {
    id: AthleteId;
    name: string;
    email: NormalizedEmail;
    emailVerified: boolean;
    isBanned: boolean;
    stripeConnectAccountId: StripeConnectAccountId | null;
    stripeConnectDetailsSubmitted: boolean;
    stripeConnectPayoutsEnabled: boolean;
  };
  remindersSent: number;
  approvedAt: Date[];
  amountAtRiskCents: Cents;
  lastNudgedAt: Date | null;
  lastNudgedBy: StaffId | null;
};

const BLOCKED_WHERE = { athlete: STAFF_VISIBLE_ATHLETE, auctions: { some: blockedApproved() } };

const BLOCKED_SELECT = {
  id: true,
  payoutRemindersSent: true,
  payoutLastNudgedAt: true,
  payoutLastNudgedBy: true,
  race: { select: { name: true } },
  athlete: {
    select: {
      id: true,
      name: true,
      email: true,
      emailVerifiedAt: true,
      isBanned: true,
      stripeConnectAccountId: true,
      stripeConnectDetailsSubmitted: true,
      stripeConnectPayoutsEnabled: true,
    },
  },
  auctions: {
    where: blockedApproved(),
    select: {
      sponsorshipProof: { select: { reviewedAt: true } },
      bids: { where: { status: 'WON' }, select: { amountCents: true }, take: 1 },
    },
  },
} as const;

type BlockedEntry = {
  id: string;
  payoutRemindersSent: number;
  payoutLastNudgedAt: Date | null;
  payoutLastNudgedBy: string | null;
  race: { name: string };
  athlete: {
    id: string;
    name: string;
    email: string;
    emailVerifiedAt: Date | null;
    isBanned: boolean;
    stripeConnectAccountId: string | null;
    stripeConnectDetailsSubmitted: boolean;
    stripeConnectPayoutsEnabled: boolean;
  };
  auctions: { sponsorshipProof: { reviewedAt: Date | null } | null; bids: { amountCents: number }[] }[];
};

function amountAtRisk(entry: BlockedEntry): Cents {
  return entry.auctions
    .flatMap((auction) => auction.bids)
    .reduce((total, bid) => addCents(total, cents(bid.amountCents)), cents(0));
}

function toRow(entry: BlockedEntry): StaffBlockedRow {
  return {
    raceEntryId: raceEntryId(entry.id),
    raceName: entry.race.name,
    athlete: {
      id: athleteId(entry.athlete.id),
      name: entry.athlete.name,
      email: normalizeEmail(entry.athlete.email),
      emailVerified: entry.athlete.emailVerifiedAt !== null,
      isBanned: entry.athlete.isBanned,
      stripeConnectAccountId:
        entry.athlete.stripeConnectAccountId === null
          ? null
          : stripeConnectAccountId(entry.athlete.stripeConnectAccountId),
      stripeConnectDetailsSubmitted: entry.athlete.stripeConnectDetailsSubmitted,
      stripeConnectPayoutsEnabled: entry.athlete.stripeConnectPayoutsEnabled,
    },
    remindersSent: entry.payoutRemindersSent,
    approvedAt: entry.auctions.flatMap((auction) => auction.sponsorshipProof?.reviewedAt ?? []),
    amountAtRiskCents: amountAtRisk(entry),
    lastNudgedAt: entry.payoutLastNudgedAt,
    lastNudgedBy: entry.payoutLastNudgedBy === null ? null : staffId(entry.payoutLastNudgedBy),
  };
}

@Injectable()
export class StaffBlockedPayoutsUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  async listBlocked(): Promise<StaffBlockedRow[]> {
    const entries = await this.prisma.raceEntry.findMany({
      where: BLOCKED_WHERE,
      select: BLOCKED_SELECT,
      orderBy: { id: 'asc' },
    });

    return entries.map(toRow);
  }

  async findBlocked(id: RaceEntryId): Promise<StaffBlockedRow | null> {
    const entry = await this.prisma.raceEntry.findFirst({
      where: { id, ...BLOCKED_WHERE },
      select: BLOCKED_SELECT,
    });

    return entry === null ? null : toRow(entry);
  }

  async claimNudge(id: RaceEntryId, previous: Date | null, now: Date, by: StaffId): Promise<boolean> {
    const claimed = await this.prisma.raceEntry.updateMany({
      where: {
        id,
        payoutLastNudgedAt: previous,
        athlete: BLOCKED_ATHLETE,
        auctions: { some: blockedApproved() },
      },
      data: { payoutLastNudgedAt: now, payoutLastNudgedBy: by },
    });

    return claimed.count === 1;
  }

  async revertNudge(id: RaceEntryId, now: Date, previous: { at: Date | null; by: StaffId | null }): Promise<void> {
    await this.prisma.raceEntry.updateMany({
      where: { id, payoutLastNudgedAt: now },
      data: { payoutLastNudgedAt: previous.at, payoutLastNudgedBy: previous.by },
    });
  }
}

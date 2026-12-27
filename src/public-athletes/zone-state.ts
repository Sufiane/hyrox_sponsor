import type { AuctionId } from '../common/ids';
import { ZONE_ORDER, type BodyZoneValue } from '../zones/zone-order';
import type { PublicProfileZone, PublicZoneState } from './dto/public-athlete-profile-response';

export type AuctionStatusValue = 'SCHEDULED' | 'OPEN' | 'CLOSED';

export type AuctionOutcomeValue =
  | 'PENDING'
  | 'AWAITING_PROOF'
  | 'PROOF_APPROVED'
  | 'COMPLETED'
  | 'REFUNDED'
  | 'DISPUTED'
  | 'FORFEITED_FEE'
  | 'NO_SALE'
  | 'PAYMENT_PENDING'
  | 'PAYMENT_FAILED'
  | 'PAYMENT_ACTION_REQUIRED';

export type AuctionZoneRow = {
  auctionId: AuctionId;
  zone: BodyZoneValue;
  status: AuctionStatusValue;
  outcome: AuctionOutcomeValue;
  hasLeader: boolean;
};

type ClosedClass = 'sponsored' | 'heldIfLeader' | 'available';

const CLOSED_CLASS: Record<AuctionOutcomeValue, ClosedClass> = {
  PENDING: 'heldIfLeader',
  PAYMENT_PENDING: 'heldIfLeader',
  PAYMENT_ACTION_REQUIRED: 'heldIfLeader',
  AWAITING_PROOF: 'sponsored',
  PROOF_APPROVED: 'sponsored',
  COMPLETED: 'sponsored',
  DISPUTED: 'sponsored',
  NO_SALE: 'available',
  REFUNDED: 'available',
  FORFEITED_FEE: 'available',
  PAYMENT_FAILED: 'available',
};

function closedState(row: AuctionZoneRow): PublicZoneState {
  const outcomeClass = CLOSED_CLASS[row.outcome];

  if (outcomeClass === 'sponsored') {
    return 'sponsored';
  }

  if (outcomeClass === 'heldIfLeader' && row.hasLeader) {
    return 'held';
  }

  return 'available';
}

export function zoneStateOf(row: AuctionZoneRow): PublicZoneState {
  if (row.status === 'CLOSED') {
    return closedState(row);
  }

  if (row.status === 'OPEN' && row.hasLeader) {
    return 'held';
  }

  return 'available';
}

export function buildZones(rows: AuctionZoneRow[]): PublicProfileZone[] {
  const byZone = new Map(rows.map((row) => [row.zone, row]));

  return ZONE_ORDER.map((zone) => {
    const row = byZone.get(zone);

    return { zone, state: row ? zoneStateOf(row) : 'available', auctionId: row ? row.auctionId : null };
  });
}

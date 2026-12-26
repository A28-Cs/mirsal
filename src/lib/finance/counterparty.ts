// VIORA — Counterparty derivation for the two-party (admin hub <-> party) model.
//
// Every Transaction is a two-party entry: the ADMIN HUB (implicit) plus one
// counterparty. This module decides WHO that counterparty is and WHICH WAY
// the money moved (`direction`), so every write path derives it the same way
// instead of each one guessing inline.
//
// Booking revenue's counterparty is the OWNER, not the guest (see plan D5):
// the guest is the *source* of the cash, but the *account* it accrues to is
// the owner's. `guest` stays a valid PartyType for genuinely guest-facing
// entries (deposits held, refunds, damage charges) entered manually.

import { prisma } from '@/lib/prisma';
import type { TransactionType, PartyType, TxDirection } from '@/types';

export interface CounterpartyRef {
  type: PartyType;
  id: string;
  name: string;
}

export const UNASSIGNED_PARTY_ID = '__unassigned__';

/** The legacy / genuinely-unattributable bucket (غير محدد). */
export function unassignedParty(): CounterpartyRef {
  return { type: 'unassigned', id: UNASSIGNED_PARTY_ID, name: 'غير محدد' };
}

/**
 * Legacy fallback direction, used when a write path or a pre-migration row
 * has no explicit `direction`. Derived from type first, then the amount's own
 * sign for the caller-signed types.
 *
 *   revenue                -> inbound  (cash reaches the admin)
 *   expense                -> outbound (cash leaves the admin)
 *   commission             -> outbound (reduces what the admin owes the owner)
 *   settlement             -> outbound (payout to the owner)
 *   adjustment/corrective/transfer -> sign of amount (already caller-signed)
 */
export function directionForType(type: TransactionType, amount: number): TxDirection {
  switch (type) {
    case 'revenue':
      return 'inbound';
    case 'expense':
    case 'commission':
    case 'settlement':
      return 'outbound';
    case 'adjustment':
    case 'corrective_entry':
    case 'transfer':
    default:
      return amount >= 0 ? 'inbound' : 'outbound';
  }
}

export interface DeriveCounterpartyInput {
  type: TransactionType;
  /** Explicit value supplied by the caller (e.g. a manual POST body). Wins over any inference. */
  explicit?: Partial<CounterpartyRef> | null;
  ownerId?: string | null;
  propertyId?: string | null;
  bookingId?: string | null;
  amount?: number;
}

/**
 * Resolve the counterparty for a transaction write. Precedence:
 *   1. an explicit {type,id} from the caller (name resolved if omitted),
 *   2. a type-specific rule (booking-linked types -> the owner),
 *   3. unassignedParty().
 */
export async function deriveCounterparty(input: DeriveCounterpartyInput): Promise<CounterpartyRef> {
  const { explicit, ownerId, propertyId, bookingId } = input;

  if (explicit?.type && explicit.id) {
    if (explicit.name) {
      return { type: explicit.type, id: explicit.id, name: explicit.name };
    }
    const name = await resolvePartyName(explicit.type, explicit.id);
    return { type: explicit.type, id: explicit.id, name: name ?? explicit.id };
  }

  // Booking/property-linked types accrue to the OWNER (see file header, D5).
  let resolvedOwnerId = ownerId ?? null;
  if (!resolvedOwnerId && propertyId) {
    const property = await prisma.property.findUnique({
      where: { id: propertyId },
      select: { ownerId: true },
    });
    resolvedOwnerId = property?.ownerId ?? null;
  }
  if (!resolvedOwnerId && bookingId) {
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: { ownerId: true },
    });
    resolvedOwnerId = booking?.ownerId ?? null;
  }

  if (resolvedOwnerId) {
    const owner = await prisma.user.findUnique({
      where: { id: resolvedOwnerId },
      select: { name: true },
    });
    return { type: 'owner', id: resolvedOwnerId, name: owner?.name ?? 'مالك' };
  }

  return unassignedParty();
}

/** Best-effort display name lookup for an explicit counterparty ref missing a name. */
async function resolvePartyName(type: PartyType, id: string): Promise<string | null> {
  try {
    if (type === 'owner' || type === 'staff') {
      const user = await prisma.user.findUnique({ where: { id }, select: { name: true } });
      return user?.name ?? null;
    }
    if (type === 'company') {
      const company = await prisma.company.findUnique({ where: { id }, select: { name: true } });
      return company?.name ?? null;
    }
    if (type === 'guest') {
      const booking = await prisma.booking.findUnique({ where: { id }, select: { guestName: true } });
      return booking?.guestName ?? null;
    }
  } catch {
    // Best-effort only — a lookup failure falls back to the id/unassigned.
    return null;
  }
  return null; // vendor: no dedicated model yet, caller must supply a name.
}

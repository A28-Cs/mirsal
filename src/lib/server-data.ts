// VIORA — server-side data seam
//
// This module is the SINGLE place the API routes read booking/unit data from.
// When USE_DATABASE=true and DATABASE_URL is configured, it queries
// PostgreSQL (see src/lib/repository.ts). Otherwise it falls back to the
// in-repo mock seed so the iCal export + sync endpoints still work out of the
// box for demos. Route handlers never change.

import { Booking, ChannelLink } from '@/types';
import { mockBookings, mockUnits, mockProperties } from '@/lib/mock-data';
import { isDatabaseEnabled } from '@/lib/db';
import {
  dbGetBookingsForUnit,
  dbGetUnit,
  dbGetProperty,
  dbUnitExists,
  dbGetChannelLinksForUnit,
} from '@/lib/repository';

/** All bookings for a unit (server source of truth). */
export async function getBookingsForUnit(unitId: string): Promise<Booking[]> {
  if (isDatabaseEnabled()) {
    return dbGetBookingsForUnit(unitId);
  }
  return mockBookings.filter((b) => b.unitId === unitId);
}

/** Human-readable label for a unit, e.g. "فيورا ريزيدنس - 101". */
export async function getUnitLabel(unitId: string): Promise<string> {
  if (isDatabaseEnabled()) {
    const unit = await dbGetUnit(unitId);
    if (!unit) return unitId;
    const property = await dbGetProperty(unit.propertyId);
    return property ? `${property.nameAr} - ${unit.unitNumber}` : unit.unitNumber;
  }
  const unit = mockUnits.find((u) => u.id === unitId);
  if (!unit) return unitId;
  const property = mockProperties.find((p) => p.id === unit.propertyId);
  return property ? `${property.nameAr} - ${unit.unitNumber}` : unit.unitNumber;
}

/** Nightly rate (SAR) for a unit — the base rate used for Price Sync. */
export async function getUnitRate(unitId: string): Promise<number | undefined> {
  if (isDatabaseEnabled()) {
    const unit = await dbGetUnit(unitId);
    return unit?.pricePerNight;
  }
  const unit = mockUnits.find((u) => u.id === unitId);
  return unit?.pricePerNight;
}

/** Whether a unit exists (used for 404s). */
export async function unitExists(unitId: string): Promise<boolean> {
  if (isDatabaseEnabled()) {
    return dbUnitExists(unitId);
  }
  return mockUnits.some((u) => u.id === unitId);
}

/** Inbound channel links configured for a unit. */
export async function getChannelLinksForUnit(unitId: string): Promise<ChannelLink[]> {
  if (isDatabaseEnabled()) {
    return dbGetChannelLinksForUnit(unitId);
  }
  const unit = mockUnits.find((u) => u.id === unitId);
  return unit?.channelLinks ?? [];
}

import { and, desc, eq, sql } from "drizzle-orm";
import type { Reader, Tx, Writer } from "../db/client.js";
import { odometerReading } from "../db/schema.js";
import { RENTAL_NEVER_RAN } from "./lease.js";

type WriteDb = Writer | Tx;
type ReadDb = Reader | Writer | Tx;

export interface NewOdometerReading {
  id: string;
  businessId: string;
  vehicleId: string;
  readingKm: number;
  readOn: string;
  source: "photo" | "in_person" | "reported" | "at_return";
  leaseId?: string;
  tripId?: string;
  attachmentId?: string;
  note?: string;
}

/** INV-19/W-18: how a reading was obtained is part of the reading. */
export async function insertOdometerReading(
  db: WriteDb,
  values: NewOdometerReading,
): Promise<void> {
  await db.insert(odometerReading).values(values);
}

export interface OdometerReadingRow {
  id: string;
  readingKm: number;
  readOn: string;
}

/** The most recent reading taken against this lease — where the next mileage assessment starts from. `undefined` means the handover reading (F-2.1) is the only one so far, or none exists yet. */
export async function findLatestOdometerReadingForLease(
  db: ReadDb,
  leaseId: string,
): Promise<OdometerReadingRow | undefined> {
  const rows = await db
    .select({
      id: odometerReading.id,
      readingKm: odometerReading.readingKm,
      readOn: odometerReading.readOn,
    })
    .from(odometerReading)
    .where(eq(odometerReading.leaseId, leaseId))
    .orderBy(desc(odometerReading.readOn), desc(odometerReading.createdAt))
    .limit(1);
  return rows[0];
}

/**
 * F-3.5/UC-13/GAP-68: the maintenance prompt's own "latest reading on
 * file" — every reading against this vehicle regardless of source or which
 * lease/trip (if any) it was taken under, unlike `findLatestOdometerReadingForLease`'s
 * own lease scope. `undefined` means this vehicle has no odometer history
 * at all yet. A handover reading of a rental cancelled before it started is
 * dated a day that rental never had, so it is not one of them (GAP-278).
 */
export async function findLatestOdometerReadingForVehicle(
  db: ReadDb,
  vehicleId: string,
): Promise<OdometerReadingRow | undefined> {
  const rows = await db
    .select({
      id: odometerReading.id,
      readingKm: odometerReading.readingKm,
      readOn: odometerReading.readOn,
    })
    .from(odometerReading)
    .where(
      and(
        eq(odometerReading.vehicleId, vehicleId),
        sql`NOT EXISTS (SELECT 1 FROM lease
              WHERE lease.id = ${odometerReading.leaseId} AND ${RENTAL_NEVER_RAN})`,
      ),
    )
    .orderBy(desc(odometerReading.readOn), desc(odometerReading.createdAt))
    .limit(1);
  return rows[0];
}

/** The idempotency read for `odometer_reading_lease_id_read_on_key` — a second submission for the same lease and date is a no-op, read back rather than re-inserted. */
export async function findOdometerReadingByLeaseAndDate(
  db: ReadDb,
  leaseId: string,
  readOn: string,
): Promise<OdometerReadingRow | undefined> {
  const rows = await db
    .select({
      id: odometerReading.id,
      readingKm: odometerReading.readingKm,
      readOn: odometerReading.readOn,
    })
    .from(odometerReading)
    .where(and(eq(odometerReading.leaseId, leaseId), eq(odometerReading.readOn, readOn)))
    .limit(1);
  return rows[0];
}

export async function findOdometerReadingForBusiness(
  db: ReadDb,
  businessId: string,
  id: string,
): Promise<OdometerReadingRow | undefined> {
  const rows = await db
    .select({
      id: odometerReading.id,
      readingKm: odometerReading.readingKm,
      readOn: odometerReading.readOn,
    })
    .from(odometerReading)
    .where(and(eq(odometerReading.id, id), eq(odometerReading.businessId, businessId)))
    .limit(1);
  return rows[0];
}

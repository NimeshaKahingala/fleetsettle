import { and, eq, isNull, lte, sql } from "drizzle-orm";
import type { Reader, Tx, Writer } from "../db/client.js";
import { deposit, driver, vehicle, vehicleDocument } from "../db/schema.js";
import { sumDepositMovementsBulk } from "./driver-money.js";

type ReadDb = Reader | Writer | Tx;

export interface VehicleDocumentWarningRow {
  vehicleId: string;
  registration: string;
  docType: string;
  expiryDate: string;
}

/** F-10.1/UC-92: every vehicle document expiring on or before `throughDate` — already-expired ones included, since the flow keeps warning until the new date is entered rather than dropping off the list. GAP-264: an archived vehicle is left out, as an archived driver is below; unarchiving brings its warning back. */
export async function listExpiringVehicleDocuments(
  db: ReadDb,
  businessId: string,
  throughDate: string,
): Promise<VehicleDocumentWarningRow[]> {
  const rows = await db
    .select({
      vehicleId: vehicle.id,
      registration: vehicle.registration,
      docType: vehicleDocument.docType,
      expiryDate: vehicleDocument.expiryDate,
    })
    .from(vehicleDocument)
    .innerJoin(vehicle, eq(vehicle.id, vehicleDocument.vehicleId))
    .where(
      and(
        eq(vehicle.businessId, businessId),
        eq(vehicle.lifecycle, "active"),
        lte(vehicleDocument.expiryDate, throughDate),
      ),
    );
  return rows;
}

export interface DriverLicenceWarningRow {
  driverId: string;
  name: string;
  expiryDate: string;
}

/**
 * F-10.1/UC-92: "plus the driver's licence already held on his record" — the
 * same warning window, a different table. GAP-239 review item 7: archived
 * drivers excluded — F-1.11's archive "removes him from pickers and
 * new-record lists", he is not driving, and F-1.12 refuses an edit to an
 * archived driver, so his warning could otherwise be cleared only by
 * unarchiving, editing and archiving again. Unarchiving brings it back.
 */
export async function listExpiringDriverLicences(
  db: ReadDb,
  businessId: string,
  throughDate: string,
): Promise<DriverLicenceWarningRow[]> {
  const rows = await db
    .select({ driverId: driver.id, name: driver.name, expiryDate: driver.licenceExpiry })
    .from(driver)
    .where(
      and(
        eq(driver.businessId, businessId),
        isNull(driver.voidedAt),
        lte(driver.licenceExpiry, throughDate),
      ),
    );
  return rows.map((r) => ({
    driverId: r.driverId,
    name: r.name,
    expiryDate: r.expiryDate as string,
  }));
}

export interface DepositReleaseRow {
  depositId: string;
  partyType: "customer" | "driver";
  partyId: string;
  holdReleaseDate: string;
  heldMinor: bigint;
}

/**
 * F-2.7/UC-16 step 6, W-29: every deposit whose hold window has reached its
 * release date and is still sitting in it — or, with `includeUpcoming`,
 * every deposit on hold at all (the early-release list, GAP-232 review 4c).
 *
 * L-3: originally summed each deposit's own movements in a loop, one query
 * per deposit — the same N+1 shape `sumDepositsHeld` (queries/reports.ts)
 * had, fixed here the identical way, via `sumDepositMovementsBulk`.
 */
export async function listDepositsDueForRelease(
  db: ReadDb,
  businessId: string,
  today: string,
  opts: { includeUpcoming?: boolean } = {},
): Promise<DepositReleaseRow[]> {
  const rows = await db
    .select({
      id: deposit.id,
      partyType: deposit.partyType,
      partyCustomerId: deposit.partyCustomerId,
      partyDriverId: deposit.partyDriverId,
      holdReleaseDate: deposit.holdReleaseDate,
    })
    .from(deposit)
    .where(
      and(
        eq(deposit.businessId, businessId),
        eq(deposit.status, "hold_window"),
        sql`${deposit.holdReleaseDate} IS NOT NULL`,
        opts.includeUpcoming === true ? undefined : lte(deposit.holdReleaseDate, today),
      ),
    )
    .orderBy(deposit.holdReleaseDate, deposit.id);

  const sums = await sumDepositMovementsBulk(
    db,
    rows.map((r) => r.id),
  );
  return (
    rows
      .map((row) => ({
        depositId: row.id,
        partyType: row.partyType as "customer" | "driver",
        partyId: (row.partyCustomerId ?? row.partyDriverId) as string,
        holdReleaseDate: row.holdReleaseDate as string,
        // eslint-disable-next-line no-restricted-syntax -- allow: sums is seeded with 0n for every id in rows above, so row.id always has an entry here
        heldMinor: sums.get(row.id) ?? 0n,
      }))
      // GAP-231 review (B1b): a deposit on hold with nothing in it — its
      // `taken` voided after the hold began — has nothing to release, and
      // every release action on it is refused; listing it would be a row
      // no one can clear (the GAP-236 defect, reached another way). It stays
      // open and on the customer's own screen, where the handover amount
      // can be recorded again as a top-up.
      .filter((row) => row.heldMinor > 0n)
  );
}

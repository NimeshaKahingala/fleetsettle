import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, or, sql, type SQL } from "drizzle-orm";
import type { Reader, Tx, Writer } from "../db/client.js";
import {
  vehicle,
  vehicleArrangement,
  vehicleDayAllocation,
  vehicleDocument,
  vehicleUnavailability,
} from "../db/schema.js";

type WriteDb = Writer | Tx;
/** Reads run from either the reader (the common case) or a writer/tx already open for a write in the same flow. */
type ReadDb = Reader | Writer | Tx;

export interface NewVehicle {
  id: string;
  businessId: string;
  registration: string;
  vehicleType: string;
}

export async function insertVehicle(db: WriteDb, values: NewVehicle): Promise<void> {
  await db.insert(vehicle).values(values);
}

export interface NewVehicleArrangement {
  id: string;
  vehicleId: string;
  arrangement: "A" | "B" | "C";
  effectiveFrom: string;
}

export async function insertVehicleArrangement(
  db: WriteDb,
  values: NewVehicleArrangement,
): Promise<void> {
  await db.insert(vehicleArrangement).values(values);
}

export interface UpsertVehicleDocument {
  id: string;
  vehicleId: string;
  docType: string;
  expiryDate: string;
  reference?: string;
}

/** UC-92: one row per `(vehicle_id, doc_type)` — a renewal replaces the date, never adds a row (DM §4's unique index is the upsert target). */
export async function upsertVehicleDocument(
  db: WriteDb,
  values: UpsertVehicleDocument,
): Promise<void> {
  await db
    .insert(vehicleDocument)
    .values(values)
    .onConflictDoUpdate({
      target: [vehicleDocument.vehicleId, vehicleDocument.docType],
      set: {
        expiryDate: values.expiryDate,
        reference: values.reference,
        updatedAt: sql`now()`,
      },
    });
}

export interface VehicleRow {
  id: string;
  registration: string;
  vehicleType: string;
  lifecycle: "active" | "archived" | "disposed";
  arrangement: "A" | "B" | "C" | null;
  serviceIntervalKm: number | null;
  purchaseCostMinor: bigint | null;
}

const CURRENT_ARRANGEMENT = and(
  eq(vehicleArrangement.vehicleId, vehicle.id),
  isNull(vehicleArrangement.effectiveTo),
);

/** Scoped by `businessId` — the same shape every P2+ read gets (CLAUDE.md → Tenancy). */
export async function findVehicleForBusiness(
  db: ReadDb,
  businessId: string,
  vehicleId: string,
): Promise<VehicleRow | undefined> {
  const rows = await db
    .select({
      id: vehicle.id,
      registration: vehicle.registration,
      vehicleType: vehicle.vehicleType,
      lifecycle: vehicle.lifecycle,
      arrangement: vehicleArrangement.arrangement,
      serviceIntervalKm: vehicle.serviceIntervalKm,
      purchaseCostMinor: vehicle.purchaseCostMinor,
    })
    .from(vehicle)
    .leftJoin(vehicleArrangement, CURRENT_ARRANGEMENT)
    .where(and(eq(vehicle.id, vehicleId), eq(vehicle.businessId, businessId)))
    .limit(1);
  return rows[0] as VehicleRow | undefined;
}

/**
 * F-3.5/UC-13/GAP-68: the vehicle's own optional service interval, in
 * kilometres — editable on its own page, never required to save the
 * vehicle (U-2). `null` clears it, the same "no interval, no prompt"
 * reading `findLastMaintenanceOdometerKm`'s own doc comment gives W-56.
 *
 * NL-2, 31 Aug 2026: `businessId` in the `WHERE` — the identical
 * `setVehicleLifecycle` fix above (Copilot review, PR #144), applied to
 * its own sibling that missed it. The caller already gates on
 * `findVehicleForBusiness` first; this is the write itself asserting
 * tenancy too, not a substitute for that check.
 */
export async function setVehicleServiceInterval(
  db: WriteDb,
  businessId: string,
  vehicleId: string,
  serviceIntervalKm: number | null,
): Promise<void> {
  await db
    .update(vehicle)
    .set({ serviceIntervalKm })
    .where(and(eq(vehicle.id, vehicleId), eq(vehicle.businessId, businessId)));
}

/**
 * GAP-239/F-1.12: `FOR UPDATE` on the vehicle row alone. Not through
 * `findVehicleForBusiness` — its `LEFT JOIN vehicle_arrangement` puts that
 * table on the nullable side of an outer join, where Postgres refuses
 * `FOR UPDATE` outright. Locking first is what keeps a concurrent archive
 * from landing between the lifecycle check and the edit.
 */
export async function lockVehicleForUpdate(
  db: Tx,
  businessId: string,
  vehicleId: string,
): Promise<{ lifecycle: "active" | "archived" | "disposed" } | undefined> {
  const rows = await db
    .select({ lifecycle: vehicle.lifecycle })
    .from(vehicle)
    .where(and(eq(vehicle.id, vehicleId), eq(vehicle.businessId, businessId)))
    .limit(1)
    .for("update");
  return rows[0] as { lifecycle: "active" | "archived" | "disposed" } | undefined;
}

/**
 * GAP-239 review item 4. `UNIQUE (business_id, registration)` (DM §4)
 * compares bytes, so `nb-9999` and `NB 9999` could be two vehicles — one
 * plate, two ledgers. A registration is compared here with case, spaces,
 * hyphens and en/em dashes ignored (the dashes added in the second review —
 * a phone keyboard's autocorrect turns "-" into "–"): no two real plates
 * differ only in those, so refusing such a pair is the conservative answer.
 * Done in SQL on both sides, so the stored and the offered value are
 * normalised by the same function — and **DM D-22's planned index must use
 * this exact expression**, or the index and this check will disagree. The
 * hyphen is last in the bracket so it is literal, not a range.
 */
const normalisedRegistration = (value: SQL | string) =>
  sql`lower(regexp_replace(${value}, '[[:space:]–—-]', '', 'g'))`;

/**
 * Serialises every registration write in one business for the rest of the
 * transaction. The normalised check below is a read, so without this two
 * concurrent saves of `NB-1` and `nb 1` could both find nothing and both
 * commit; the byte-level UNIQUE would not stop them. Transaction-scoped —
 * released at commit or rollback, never held by an idle connection.
 */
export async function lockVehicleRegistrations(db: Tx, businessId: string): Promise<void> {
  await db.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`vehicle_registration:${businessId}`}, 0))`,
  );
}

/** True when another vehicle in this business already carries this plate, compared as `normalisedRegistration` describes — archived and disposed vehicles included, the same scope the UNIQUE constraint has. */
export async function registrationTakenInBusiness(
  db: Tx,
  businessId: string,
  registration: string,
  exceptVehicleId?: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: vehicle.id })
    .from(vehicle)
    .where(
      and(
        eq(vehicle.businessId, businessId),
        sql`${normalisedRegistration(sql`${vehicle.registration}`)} = ${normalisedRegistration(registration)}`,
        ...(exceptVehicleId !== undefined ? [ne(vehicle.id, exceptVehicleId)] : []),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/** GAP-239/F-1.12: registration and type only — every other column has its own flow. */
export interface VehicleDetailsPatch {
  registration?: string;
  vehicleType?: string;
}

/** GAP-239/F-1.12 — `businessId` in the `WHERE`, the same discipline as `setVehicleLifecycle` above. A duplicate registration surfaces as the UNIQUE violation the caller maps to 409. */
export async function updateVehicleRow(
  db: WriteDb,
  businessId: string,
  vehicleId: string,
  patch: VehicleDetailsPatch,
): Promise<void> {
  await db
    .update(vehicle)
    .set(patch)
    .where(and(eq(vehicle.id, vehicleId), eq(vehicle.businessId, businessId)));
}

/** GAP-185/UC-106: "purchase price" is entered alongside a loan (F-12.1) but lives on the vehicle itself, never required (U-2). */
export async function setVehiclePurchaseCost(
  db: WriteDb,
  vehicleId: string,
  purchaseCostMinor: bigint | null,
): Promise<void> {
  await db.update(vehicle).set({ purchaseCostMinor }).where(eq(vehicle.id, vehicleId));
}

/**
 * GAP-36/A9b item 2: the `lifecycle` column DM §4 has carried since `0001`.
 * `mileage_package`'s `archived_at` is the reference pattern for entity
 * archiving, but this table already has its own three-state column —
 * archiving is a plain transition on it, not a second mechanism.
 *
 * GAP-264: `archivedOn` moves with it, the business date the caller derived
 * from `businessToday()`. Migration 0044's guard reads both.
 */
/**
 * Copilot review, PR #144: this UPDATE carried no `business_id` predicate —
 * the exact shape GAP-190/B14 fixed elsewhere in this schema (a wrong id
 * silently mutating another tenant's row). Both callers already gate on
 * `findVehicleForBusiness` first, so this was not reachable today, but the
 * write itself asserting tenancy is the standing discipline this schema
 * uses everywhere else — a caller's earlier check is not a substitute.
 */
export async function setVehicleLifecycle(
  db: WriteDb,
  businessId: string,
  vehicleId: string,
  next: { lifecycle: "active"; archivedOn: null } | { lifecycle: "archived"; archivedOn: string },
): Promise<void> {
  await db
    .update(vehicle)
    .set(next)
    .where(and(eq(vehicle.id, vehicleId), eq(vehicle.businessId, businessId)));
}

/**
 * GAP-316: what a move of the vehicle and a daily lease being started both take
 * before anything else, so that whichever is second sees what the first did.
 * Every row of the vehicle and not just the current one: the move closes that
 * one and opens another, and somebody who waited must still have a row to wait
 * for. It answers nothing itself: read the arrangement after it, not before.
 *
 * Nothing else locks this table, and both take it first, so it cannot be part
 * of a deadlock. The vehicle's own row could be: a rental being started locks
 * that and then its days, where a move and a confirm hold days first.
 */
export async function lockVehicleArrangements(
  tx: Tx,
  vehicleId: string,
  strength: "share" | "no key update",
): Promise<void> {
  await tx
    .select({ id: vehicleArrangement.id })
    .from(vehicleArrangement)
    .where(eq(vehicleArrangement.vehicleId, vehicleId))
    .orderBy(asc(vehicleArrangement.effectiveFrom))
    .for(strength);
}

export interface CurrentVehicleArrangementRow {
  id: string;
  arrangement: "A" | "B" | "C";
  effectiveFrom: string;
}

/**
 * F-1.2/GAP-54: the current row itself (id + own start date), not just the
 * letter `CURRENT_ARRANGEMENT`/`findVehicleForBusiness` project — changing
 * it needs both to close the old row and to validate the new effective
 * date against it.
 *
 * NL-2/L-2, 31 Aug 2026: `vehicle_arrangement` carries no `business_id` of
 * its own — joined through `vehicle`, the same table every other reader of
 * this row already resolves tenancy through. `changeVehicleArrangement`'s
 * own caller already gates on `findVehicleForBusiness` first, so this
 * closes no live route — the same defence-in-depth PR #144 already applied
 * to `setVehicleLifecycle`.
 */
export async function findCurrentVehicleArrangementRow(
  db: ReadDb,
  businessId: string,
  vehicleId: string,
): Promise<CurrentVehicleArrangementRow | undefined> {
  const rows = await db
    .select({
      id: vehicleArrangement.id,
      arrangement: vehicleArrangement.arrangement,
      effectiveFrom: vehicleArrangement.effectiveFrom,
    })
    .from(vehicleArrangement)
    .innerJoin(vehicle, eq(vehicle.id, vehicleArrangement.vehicleId))
    .where(
      and(
        eq(vehicleArrangement.vehicleId, vehicleId),
        eq(vehicle.businessId, businessId),
        isNull(vehicleArrangement.effectiveTo),
      ),
    )
    .limit(1);
  return rows[0] as CurrentVehicleArrangementRow | undefined;
}

/**
 * F-1.2/GAP-54: the first write that ever closes a `vehicle_arrangement`
 * row. Must land before the replacement's `INSERT` in the same
 * transaction — the exclusion constraint is not deferred, so the old range
 * has to stop overlapping first (the same ordering `endDailyLeaseRow`
 * needs).
 *
 * NL-2/L-2, 31 Aug 2026: same tenancy fix as `findCurrentVehicleArrangementRow`
 * above — no direct `business_id` column, so scoped via a subquery against
 * `vehicle` rather than a join (Postgres `UPDATE` has no native join
 * clause). `id` here is always the value that same, now business-scoped
 * read just returned, so this is belt-and-braces on an already-correct
 * caller, not a fix to a reachable gap.
 */
export async function endVehicleArrangementRow(
  db: WriteDb,
  businessId: string,
  id: string,
  effectiveTo: string,
): Promise<void> {
  await db
    .update(vehicleArrangement)
    .set({ effectiveTo })
    .where(
      and(
        eq(vehicleArrangement.id, id),
        inArray(
          vehicleArrangement.vehicleId,
          db.select({ id: vehicle.id }).from(vehicle).where(eq(vehicle.businessId, businessId)),
        ),
      ),
    );
}

/**
 * §6.7/UC-94/GAP-56: the arrangement in force on `asOf`, not necessarily
 * today's. Deliberately a separate query from `CURRENT_ARRANGEMENT` above —
 * that one backs the vehicle-overview badge and the client's gating, both
 * of which want "now"; this one backs a money default, which wants
 * "whenever the cost was actually incurred" (U-8: catch-up is the ordinary
 * case, not the exception).
 */
export async function findVehicleArrangementAsOf(
  db: ReadDb,
  vehicleId: string,
  asOf: string,
): Promise<"A" | "B" | "C" | null> {
  const rows = await db
    .select({ arrangement: vehicleArrangement.arrangement })
    .from(vehicleArrangement)
    .where(
      and(
        eq(vehicleArrangement.vehicleId, vehicleId),
        lte(vehicleArrangement.effectiveFrom, asOf),
        or(isNull(vehicleArrangement.effectiveTo), gte(vehicleArrangement.effectiveTo, asOf)),
      ),
    )
    .limit(1);
  return (rows[0]?.arrangement as "A" | "B" | "C" | undefined) ?? null;
}

export interface VehicleOccupiedDayRow {
  businessDate: string;
  arrangement: "A" | "B" | "C";
  sourceType: string;
  sourceId: string;
  isHold: boolean;
}

/**
 * UC-95, "a single indexed range scan" (DM §2 on `vehicle_day_allocation`) —
 * one row per occupied day; an absent date is not scheduled, the same
 * convention `day_record` already uses for an off-pattern day. This answers
 * "is the vehicle free," which is what booking a lease or a trip actually
 * needs before it can start. What happened on each day, which the calendar
 * screen shows as well, is `readVehicleCalendar` (domain/vehicle-calendar.ts).
 */
export async function listOccupiedDaysForVehicle(
  db: ReadDb,
  businessId: string,
  vehicleId: string,
  fromDate: string,
  toDate: string,
): Promise<VehicleOccupiedDayRow[]> {
  const rows = await db
    .select({
      businessDate: vehicleDayAllocation.businessDate,
      arrangement: vehicleDayAllocation.arrangement,
      sourceType: vehicleDayAllocation.sourceType,
      sourceId: vehicleDayAllocation.sourceId,
      isHold: vehicleDayAllocation.isHold,
    })
    .from(vehicleDayAllocation)
    .where(
      and(
        eq(vehicleDayAllocation.businessId, businessId),
        eq(vehicleDayAllocation.vehicleId, vehicleId),
        gte(vehicleDayAllocation.businessDate, fromDate),
        lte(vehicleDayAllocation.businessDate, toDate),
        isNull(vehicleDayAllocation.voidedAt), // D-11/W-58 — a voided day is not on the calendar
      ),
    )
    // A hold before the booking that shares its day: whoever reads by date keeps the last.
    .orderBy(asc(vehicleDayAllocation.businessDate), desc(vehicleDayAllocation.isHold));
  return rows as VehicleOccupiedDayRow[];
}

export interface VehicleDocumentRow {
  docType: "insurance" | "registration" | "revenue_licence" | "permit" | "emissions";
  expiryDate: string;
  reference: string | null;
}

/**
 * Vehicle overview's paperwork tab (Web-P5). `vehicle_document` carries no
 * `business_id` of its own (DM §4's DDL) — the caller must already have
 * confirmed `vehicleId` belongs to this business via `findVehicleForBusiness`
 * first, the same order `getVehicleCalendarHandler`/`upsertVehicleDocumentHandler`
 * already use.
 */
export async function listVehicleDocumentsForVehicle(
  db: ReadDb,
  vehicleId: string,
): Promise<VehicleDocumentRow[]> {
  const rows = await db
    .select({
      docType: vehicleDocument.docType,
      expiryDate: vehicleDocument.expiryDate,
      reference: vehicleDocument.reference,
    })
    .from(vehicleDocument)
    .where(eq(vehicleDocument.vehicleId, vehicleId));
  return rows as VehicleDocumentRow[];
}

export async function listVehiclesForBusiness(
  db: ReadDb,
  businessId: string,
): Promise<VehicleRow[]> {
  const rows = await db
    .select({
      id: vehicle.id,
      registration: vehicle.registration,
      vehicleType: vehicle.vehicleType,
      lifecycle: vehicle.lifecycle,
      arrangement: vehicleArrangement.arrangement,
      serviceIntervalKm: vehicle.serviceIntervalKm,
      purchaseCostMinor: vehicle.purchaseCostMinor,
    })
    .from(vehicle)
    .leftJoin(vehicleArrangement, CURRENT_ARRANGEMENT)
    .where(eq(vehicle.businessId, businessId))
    .orderBy(vehicle.createdAt);
  return rows as VehicleRow[];
}

export interface NewVehicleUnavailability {
  id: string;
  businessId: string;
  vehicleId: string;
  reason: "service" | "sale_preparation" | "other";
  unavailableFrom: string;
  unavailableTo?: string;
  note?: string;
  createdBy: string;
}

export async function insertVehicleUnavailability(
  db: WriteDb,
  values: NewVehicleUnavailability,
): Promise<void> {
  await db.insert(vehicleUnavailability).values(values);
}

export interface VehicleUnavailabilityRow {
  id: string;
  businessId: string;
  vehicleId: string;
  reason: "service" | "sale_preparation" | "other";
  unavailableFrom: string;
  unavailableTo: string | null;
  note: string | null;
  voidedAt: string | null;
}

const UNAVAILABILITY_COLUMNS = {
  id: vehicleUnavailability.id,
  businessId: vehicleUnavailability.businessId,
  vehicleId: vehicleUnavailability.vehicleId,
  reason: vehicleUnavailability.reason,
  unavailableFrom: vehicleUnavailability.unavailableFrom,
  unavailableTo: vehicleUnavailability.unavailableTo,
  note: vehicleUnavailability.note,
  voidedAt: vehicleUnavailability.voidedAt,
};

/** GAP-26's void endpoint's own lookup — scoped by `businessId` (CLAUDE.md → Tenancy). */
export async function findVehicleUnavailabilityForBusiness(
  db: ReadDb,
  businessId: string,
  id: string,
): Promise<VehicleUnavailabilityRow | undefined> {
  const rows = await db
    .select(UNAVAILABILITY_COLUMNS)
    .from(vehicleUnavailability)
    .where(and(eq(vehicleUnavailability.id, id), eq(vehicleUnavailability.businessId, businessId)))
    .limit(1);
  return rows[0] as VehicleUnavailabilityRow | undefined;
}

/**
 * F-1.10/GAP-26: void, never delete — the `voidExpense` shape. Migration
 * 0019's `WHERE (voided_at IS NULL)` exclusion guard is what makes a losing
 * race here return `undefined` rather than clobber, the same shape
 * `voidCapitalContributionRow` already uses.
 */
export async function voidVehicleUnavailabilityRow(
  db: WriteDb,
  id: string,
  values: { voidedReason: string; voidedBy: string },
): Promise<{ voidedAt: string } | undefined> {
  const rows = await db
    .update(vehicleUnavailability)
    .set({ voidedAt: sql`now()`, voidedReason: values.voidedReason, voidedBy: values.voidedBy })
    .where(and(eq(vehicleUnavailability.id, id), isNull(vehicleUnavailability.voidedAt)))
    .returning({ voidedAt: vehicleUnavailability.voidedAt });
  return rows[0] as { voidedAt: string } | undefined;
}

/**
 * F-1.5's own calendar (UI §7.6): every live outage overlapping [from, to] —
 * an open-ended one (`unavailable_to IS NULL`) always overlaps, since it
 * has no far edge yet.
 */
export async function listVehicleUnavailabilityForVehicle(
  db: ReadDb,
  vehicleId: string,
  fromDate: string,
  toDate: string,
): Promise<VehicleUnavailabilityRow[]> {
  const rows = await db
    .select(UNAVAILABILITY_COLUMNS)
    .from(vehicleUnavailability)
    .where(
      and(
        eq(vehicleUnavailability.vehicleId, vehicleId),
        isNull(vehicleUnavailability.voidedAt),
        lte(vehicleUnavailability.unavailableFrom, toDate),
        or(
          isNull(vehicleUnavailability.unavailableTo),
          gte(vehicleUnavailability.unavailableTo, fromDate),
        ),
      ),
    )
    .orderBy(asc(vehicleUnavailability.unavailableFrom));
  return rows as VehicleUnavailabilityRow[];
}

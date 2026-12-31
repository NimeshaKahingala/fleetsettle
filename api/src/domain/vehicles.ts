import { addDays, newId, type BusinessDate } from "@fleetsettle/shared";
import type { Reader, Tx, Writer } from "../db/client.js";
import { isExclusionViolation, isUniqueViolation } from "../db/pg-error.js";
import {
  NotFoundError,
  ValidationError,
  VehicleAlreadyExistsError,
  VehicleArrangementChangeBlockedError,
  VehicleHasOpenLoanError,
  VehicleHasOpenTripError,
  VehicleHasRunningLeaseError,
  VehicleUnavailabilityAlreadyVoidedError,
  VehicleUnavailabilityOverlapsError,
} from "../errors/app-error.js";
import {
  endDailyLeaseRow,
  findRunningDailyLeaseForVehicle,
  listDailyLeasesWithDaysFrom,
  type VehicleDailyLeaseRow,
} from "../queries/dailyLease.js";
import { hasRecordedDayOnVehicleFrom } from "../queries/day-record.js";
import { findLastMaintenanceOdometerKm } from "../queries/expense.js";
import { findOpenLeaseForVehicle } from "../queries/lease.js";
import { findLatestOdometerReadingForVehicle } from "../queries/odometer-reading.js";
import { findOpenTripForVehicle, hasUnclosedTripForVehicle } from "../queries/trip.js";
import {
  endVehicleArrangementRow,
  findCurrentVehicleArrangementRow,
  findVehicleForBusiness,
  findVehicleUnavailabilityForBusiness,
  insertVehicle,
  insertVehicleArrangement,
  lockVehicleArrangements,
  insertVehicleUnavailability,
  lockVehicleForUpdate,
  lockVehicleRegistrations,
  registrationTakenInBusiness,
  setVehicleLifecycle,
  setVehicleServiceInterval,
  upsertVehicleDocument,
  voidVehicleUnavailabilityRow,
} from "../queries/vehicle.js";
import { listVehicleLoansForVehicle } from "../queries/vehicle-loan.js";
import { freeLeaseDaysAfter } from "./lease-closeout.js";

export interface CreateVehicleInput {
  businessId: string;
  registration: string;
  vehicleType: string;
  defaultArrangement: "A" | "B" | "C";
  insuranceExpiry?: BusinessDate;
  registrationExpiry?: BusinessDate;
  /** Injected — `businessToday()` is the one sanctioned clock read, and it belongs to the handler (IG §4.5). */
  today: BusinessDate;
}

export interface CreatedVehicle {
  vehicleId: string;
}

/**
 * F-1.1 / UC-01, one transaction: the vehicle, its opening `vehicle_arrangement`
 * row (effective from today, open-ended — F-1.2 is what ever closes it), and
 * — the one thing worth entering on the same form because it is the one
 * field that costs money by being blank — insurance and registration expiry,
 * each upserted into `vehicle_document` only if given (DM §16: `vehicle`,
 * `vehicle_arrangement`, `vehicle_document`).
 */
export async function createVehicle(
  writer: Writer,
  input: CreateVehicleInput,
): Promise<CreatedVehicle> {
  try {
    return await writer.transaction(async (tx) => {
      // GAP-239 review item 4: one plate is one vehicle however it was typed.
      await lockVehicleRegistrations(tx, input.businessId);
      if (await registrationTakenInBusiness(tx, input.businessId, input.registration)) {
        throw new VehicleAlreadyExistsError();
      }
      const vehicleId = newId();
      await insertVehicle(tx, {
        id: vehicleId,
        businessId: input.businessId,
        registration: input.registration,
        vehicleType: input.vehicleType,
      });

      await insertVehicleArrangement(tx, {
        id: newId(),
        vehicleId,
        arrangement: input.defaultArrangement,
        effectiveFrom: input.today,
      });

      if (input.insuranceExpiry !== undefined) {
        await upsertVehicleDocument(tx, {
          id: newId(),
          vehicleId,
          docType: "insurance",
          expiryDate: input.insuranceExpiry,
        });
      }
      if (input.registrationExpiry !== undefined) {
        await upsertVehicleDocument(tx, {
          id: newId(),
          vehicleId,
          docType: "registration",
          expiryDate: input.registrationExpiry,
        });
      }

      return { vehicleId };
    });
  } catch (err) {
    if (isUniqueViolation(err, "vehicle_business_id_registration_key")) {
      throw new VehicleAlreadyExistsError();
    }
    throw err;
  }
}

/**
 * GAP-292: the vehicle's daily leases, locked, and none missed. A read that
 * waits for a lease whose driver is being changed gives that lease as it now
 * stands, or not at all, and never the one that replaced it, which did not
 * exist when the read began. So each locking read is followed by a plain one,
 * which waits for nobody and sees everything committed by then: once it finds
 * no lease that is not already locked, its answer is the current one.
 */
async function lockDailyLeasesWithDaysFrom(
  tx: Tx,
  businessId: string,
  vehicleId: string,
  date: BusinessDate,
): Promise<VehicleDailyLeaseRow[]> {
  const locked = new Set<string>();
  for (;;) {
    const found = await listDailyLeasesWithDaysFrom(tx, businessId, vehicleId, date);
    if (found.every((lease) => locked.has(lease.id))) return found;
    const waitedFor = await listDailyLeasesWithDaysFrom(tx, businessId, vehicleId, date, true);
    for (const lease of waitedFor) locked.add(lease.id);
  }
}

export interface ChangeVehicleArrangementInput {
  /** NL-2/L-2, 31 Aug 2026: threaded through to `findCurrentVehicleArrangementRow`/`endVehicleArrangementRow` — neither had a `businessId` before, since `vehicle_arrangement` carries none of its own. */
  businessId: string;
  vehicleId: string;
  arrangement: "A" | "B" | "C";
  effectiveFrom: BusinessDate;
  /** GAP-118: attributed on the closed daily lease's voided allocations/day-records the same way every other void trio is (CLAUDE.md → Writes: append-only, an actor recorded). */
  userId: string;
}

export interface ChangedVehicleArrangement {
  id: string;
  vehicleId: string;
  arrangement: "A" | "B" | "C";
  effectiveFrom: string;
  effectiveTo: string | null;
}

/**
 * F-1.2/UC-94/GAP-54, one transaction: the row is never overwritten
 * (`createVehicle`'s own doc comment named this function as what ever
 * closes the opening arrangement). **Pre** (UC-94): no open lease or trip
 * conflicting with the effective date.
 *
 * The two arrangements this can close behave differently, deliberately:
 * moving off **A** refuses outright if a lease is not yet `closed` — a
 * lease carries a deposit/mileage/billing commitment only F-2.6's own
 * multi-step flow may unwind. Moving off **B** closes the current
 * `daily_lease` automatically — it is bookkeeping-only, nothing money-
 * committing happens by leaving it open, and this is F-1.2's own "daily
 * cards stop" — `generate-day-cards` (P13) never reads `vehicle_arrangement`
 * at all, only the `daily_lease` row's own dates, so closing it here is the
 * only thing that actually stops cards from continuing to generate. A lease
 * agreed to a last day is closed the same way when that day is on or after the
 * move (GAP-292): missed, it went on billing days the next arrangement bills.
 *
 * Refused when a day from the move on is already recorded for the vehicle,
 * under any daily lease: that day's money stands, and the next arrangement
 * would bill it again.
 *
 * **Locks, in this order:** the vehicle's `vehicle_arrangement` rows, which a
 * daily lease being started waits for (GAP-316); its `daily_lease` rows, first
 * to start first; its reservations; its cards. Never the vehicle row itself beyond the key share its foreign keys take: a rental being
 * written locks that row, and taking it here after the leases could deadlock.
 *
 * Ordering matters in both closes: the old row's `UPDATE` must land before
 * the new row's `INSERT` in the same transaction — `vehicle_arrangement`'s
 * exclusion constraint (like `daily_lease`'s) is not deferred, so the old
 * range has to stop overlapping first.
 */
export async function changeVehicleArrangement(
  writer: Writer,
  input: ChangeVehicleArrangementInput,
): Promise<ChangedVehicleArrangement> {
  return await writer.transaction(async (tx) => {
    await lockVehicleArrangements(tx, input.vehicleId, "no key update");
    const current = await findCurrentVehicleArrangementRow(tx, input.businessId, input.vehicleId);
    if (!current) throw new NotFoundError("This vehicle has no current arrangement");
    if (current.arrangement === input.arrangement) {
      throw new ValidationError("This vehicle is already configured for this arrangement");
    }
    if (input.effectiveFrom <= current.effectiveFrom) {
      throw new ValidationError(
        "effectiveFrom must be after the current arrangement's own start date",
      );
    }

    const openLease = await findOpenLeaseForVehicle(tx, input.vehicleId);
    if (openLease) {
      throw new VehicleArrangementChangeBlockedError(
        "This vehicle has a lease that is not yet closed — close it first (F-2.6)",
      );
    }
    const openTrip = await findOpenTripForVehicle(tx, input.vehicleId, input.effectiveFrom);
    if (openTrip) {
      throw new VehicleArrangementChangeBlockedError(
        "This vehicle has an open trip covering the effective date",
      );
    }

    if (current.arrangement === "B" && input.arrangement !== "B") {
      const dailyLeases = await lockDailyLeasesWithDaysFrom(
        tx,
        input.businessId,
        input.vehicleId,
        input.effectiveFrom,
      );
      if (dailyLeases.some((lease) => lease.effectiveFrom >= input.effectiveFrom)) {
        throw new ValidationError(
          "This vehicle has a daily lease that starts on or after that date — choose a date after its first day",
        );
      }
      // Two leases never overlap, so at most one is left.
      const closesOn = addDays(input.effectiveFrom, -1);
      for (const { id } of dailyLeases) {
        await endDailyLeaseRow(tx, id, closesOn);
        // GAP-118: moving off B leaves this lease's future occupancy and
        // cards behind otherwise — no replacement lease follows here (unlike
        // changeDailyLeaseDriver's own materialise-back), so freeing them is
        // the entire fix for this side.
        await freeLeaseDaysAfter(tx, id, closesOn, "Vehicle moved off daily lease", input.userId);
      }
      // After the freeing, which waits for a day being confirmed at this
      // moment, so that day is seen here and undoes the whole move.
      if (
        await hasRecordedDayOnVehicleFrom(
          tx,
          input.businessId,
          input.vehicleId,
          input.effectiveFrom,
        )
      ) {
        throw new ValidationError(
          "A day on or after that date is already recorded for this vehicle — choose a later date",
        );
      }
    }

    await endVehicleArrangementRow(
      tx,
      input.businessId,
      current.id,
      addDays(input.effectiveFrom, -1),
    );

    const newArrangementId = newId();
    await insertVehicleArrangement(tx, {
      id: newArrangementId,
      vehicleId: input.vehicleId,
      arrangement: input.arrangement,
      effectiveFrom: input.effectiveFrom,
    });

    return {
      id: newArrangementId,
      vehicleId: input.vehicleId,
      arrangement: input.arrangement,
      effectiveFrom: input.effectiveFrom,
      effectiveTo: null,
    };
  });
}

/**
 * GAP-36/A9b item 2: `lifecycle` moves off `'active'`, and since GAP-264 the
 * business date it happened on goes with it.
 *
 * N5 (evaluation, GAP-190): refuses while an open loan (`closedOn === null`)
 * finances this vehicle — the business liability doesn't stop existing
 * because the vehicle it financed is archived. See `VehicleHasOpenLoanError`'s
 * own comment for the race this does and does not close.
 *
 * GAP-264: refuses while the vehicle is still out, on a rental not yet
 * `closed`, a daily lease with days after today, or a trip not yet closed.
 * `lockVehicleForUpdate` comes first and is what makes those reads mean
 * anything: migration 0044's guard takes `FOR SHARE` on the same row, so a
 * rental being started at the same moment either commits first and is seen
 * here, or waits and is refused.
 *
 * Archiving twice is a no-op. Moving `archived_on` forward on a second tap
 * would quietly widen the window for late entries.
 *
 * `businessId` is threaded all the way to `setVehicleLifecycle`'s own
 * `WHERE`, not only used for the checks above — Copilot review, PR #144.
 */
export async function archiveVehicle(
  writer: Writer,
  businessId: string,
  vehicleId: string,
  /** Injected — `businessToday()` belongs to the handler (IG §4.5). */
  today: BusinessDate,
): Promise<void> {
  await writer.transaction(async (tx) => {
    const locked = await lockVehicleForUpdate(tx, businessId, vehicleId);
    if (!locked) throw new NotFoundError("No such vehicle in this business");
    if (locked.lifecycle === "archived") return;

    const loans = await listVehicleLoansForVehicle(tx, businessId, vehicleId);
    if (loans.some((loan) => loan.closedOn === null)) throw new VehicleHasOpenLoanError();

    if (await findOpenLeaseForVehicle(tx, vehicleId)) {
      throw new VehicleHasRunningLeaseError(
        "This vehicle has a rental that is not closed yet — close the rental first, then archive it",
      );
    }
    const dailyLease = await findRunningDailyLeaseForVehicle(tx, vehicleId, today);
    if (dailyLease) {
      // F-4.8 ends a lease on its first day at the earliest, so one that has
      // not started cannot be got out of the way today.
      throw new VehicleHasRunningLeaseError(
        dailyLease.effectiveFrom > today
          ? "This vehicle has a daily lease that has not started yet, so it cannot be archived today — " +
              "end the daily lease with its first day as the last day, then archive the vehicle on that day"
          : "This vehicle has a daily lease with days still to run — end the daily lease first, then archive it",
      );
    }
    if (await hasUnclosedTripForVehicle(tx, vehicleId)) throw new VehicleHasOpenTripError();

    await setVehicleLifecycle(tx, businessId, vehicleId, {
      lifecycle: "archived",
      archivedOn: today,
    });
  });
}

/** Same tenancy discipline as `archiveVehicle` above — `setVehicleLifecycle`'s own `WHERE` is what actually enforces it. */
export async function unarchiveVehicle(
  writer: Writer,
  businessId: string,
  vehicleId: string,
): Promise<void> {
  await writer.transaction((tx) =>
    setVehicleLifecycle(tx, businessId, vehicleId, { lifecycle: "active", archivedOn: null }),
  );
}

/** F-3.5/UC-13/GAP-68. `null` clears the interval — the same "no interval, no prompt" reading the rest of this feature carries. */
export async function changeVehicleServiceInterval(
  writer: Writer,
  businessId: string,
  vehicleId: string,
  serviceIntervalKm: number | null,
): Promise<void> {
  await writer.transaction((tx) =>
    setVehicleServiceInterval(tx, businessId, vehicleId, serviceIntervalKm),
  );
}

export interface VehicleMaintenanceStatus {
  /** Null whenever the figure isn't computable — no interval set, or no maintenance baseline recorded yet. Never a guessed 0 (W-56). */
  kmSinceLastServiceKm: number | null;
  due: boolean;
}

/**
 * F-3.5/UC-13/GAP-68, read live on every vehicle-detail fetch — the same
 * "a query the screen makes, not a job that writes anything" shape
 * `getPaperworkWarnings` (domain/home.ts) already uses for its own prompt.
 * **With no interval set, there is no prompt at all** — this function is
 * never even called in that case (`getVehicleHandler` short-circuits it).
 * With an interval set but no maintenance ever recorded through this
 * system, there is nothing to compare the latest reading against —
 * `kmSinceLastServiceKm` stays `null` rather than assuming the vehicle has
 * never been serviced, which W-56 rules out as a guess this document
 * cannot stand behind.
 */
export async function getVehicleMaintenanceStatus(
  reader: Reader,
  vehicleId: string,
  serviceIntervalKm: number,
): Promise<VehicleMaintenanceStatus> {
  const [latest, lastMaintenanceKm] = await Promise.all([
    findLatestOdometerReadingForVehicle(reader, vehicleId),
    findLastMaintenanceOdometerKm(reader, vehicleId),
  ]);
  if (latest === undefined || lastMaintenanceKm === undefined) {
    return { kmSinceLastServiceKm: null, due: false };
  }

  const kmSinceLastServiceKm = latest.readingKm - lastMaintenanceKm;
  // `latest` (by readOn) and lastMaintenanceKm (by the servicing expense's
  // own spentOn) are independent lookups — an out-of-order or backdated
  // entry can make this negative. W-56: that's "not available", never a
  // guessed (and here, nonsensical) figure.
  if (kmSinceLastServiceKm < 0) return { kmSinceLastServiceKm: null, due: false };
  return { kmSinceLastServiceKm, due: kmSinceLastServiceKm >= serviceIntervalKm };
}

export interface MarkVehicleUnavailableInput {
  businessId: string;
  vehicleId: string;
  reason: "service" | "sale_preparation" | "other";
  unavailableFrom: BusinessDate;
  unavailableTo?: BusinessDate;
  note?: string;
  userId: string;
}

export interface VehicleUnavailability {
  id: string;
  vehicleId: string;
  reason: "service" | "sale_preparation" | "other";
  unavailableFrom: string;
  unavailableTo: string | null;
  note: string | null;
}

/**
 * F-1.10/GAP-26: "works regardless of the vehicle's current arrangement" —
 * no arrangement check, unlike `startLease`/`startDailyLease` (GAP-84). A
 * single insert; the exclusion constraint (migration 0019) is the truth for
 * overlap, never a pre-check (CLAUDE.md → Writes) — a second live outage
 * over any of the same dates on this vehicle is caught below, not guessed
 * at in application code.
 */
export async function markVehicleUnavailable(
  writer: Writer,
  input: MarkVehicleUnavailableInput,
): Promise<VehicleUnavailability> {
  const vehicle = await findVehicleForBusiness(writer, input.businessId, input.vehicleId);
  if (!vehicle) throw new NotFoundError("No such vehicle in this business");

  const id = newId();
  try {
    await writer.transaction((tx) =>
      insertVehicleUnavailability(tx, {
        id,
        businessId: input.businessId,
        vehicleId: input.vehicleId,
        reason: input.reason,
        unavailableFrom: input.unavailableFrom,
        ...(input.unavailableTo !== undefined ? { unavailableTo: input.unavailableTo } : {}),
        ...(input.note !== undefined ? { note: input.note } : {}),
        createdBy: input.userId,
      }),
    );
  } catch (err) {
    if (isExclusionViolation(err, "vehicle_unavailability_vehicle_id_daterange_excl")) {
      throw new VehicleUnavailabilityOverlapsError();
    }
    throw err;
  }

  return {
    id,
    vehicleId: input.vehicleId,
    reason: input.reason,
    unavailableFrom: input.unavailableFrom,
    unavailableTo: input.unavailableTo ?? null,
    note: input.note ?? null,
  };
}

export interface VoidVehicleUnavailabilityInput {
  businessId: string;
  vehicleId: string;
  unavailabilityId: string;
  reason: string;
  userId: string;
}

/** F-1.10/GAP-26: void, never delete — the same correction shape every other outage-style fact in this document uses (W-58). No "end early" endpoint: the row that guessed wrong is voided, and a fresh one covers the corrected range if one is still needed. */
export async function voidVehicleUnavailability(
  writer: Writer,
  input: VoidVehicleUnavailabilityInput,
): Promise<{ voidedAt: string }> {
  const existing = await findVehicleUnavailabilityForBusiness(
    writer,
    input.businessId,
    input.unavailabilityId,
  );
  if (!existing || existing.vehicleId !== input.vehicleId) {
    throw new NotFoundError("No such outage on this vehicle");
  }
  if (existing.voidedAt !== null) throw new VehicleUnavailabilityAlreadyVoidedError();

  // The WHERE guard in voidVehicleUnavailabilityRow makes a losing race
  // against a concurrent void return undefined here rather than clobbering
  // the winner's own reason/actor — the same shape voidCapitalContribution uses.
  const voided = await writer.transaction((tx) =>
    voidVehicleUnavailabilityRow(tx, input.unavailabilityId, {
      voidedReason: input.reason,
      voidedBy: input.userId,
    }),
  );
  if (!voided) throw new VehicleUnavailabilityAlreadyVoidedError();
  return voided;
}

import { addDays, newId, type BusinessDate, type Minor } from "@fleetsettle/shared";
import type { Tx, Writer } from "../db/client.js";
import {
  isExclusionViolation,
  isPeriodClosedViolation,
  isUniqueViolation,
} from "../db/pg-error.js";
import { materializeDailyLeaseHorizon } from "./day-card-generation.js";
import { findOpenPeriodRow } from "../queries/accounting-period.js";
import {
  DailyLeaseOverlapsError,
  DayAlreadyRecordedError,
  LeaseDayAlreadyConfirmedError,
  LeaseDayAlreadyExceptedError,
  LeaseDayExceptionAlreadyVoidedError,
  NotFoundError,
  PeriodClosedError,
  ValidationError,
  VehicleArrangementMismatchError,
} from "../errors/app-error.js";
import {
  cardThatRan,
  findDayRecordByLeaseAndDate,
  repriceFutureOpenDayRecords,
  hasRecordedDayAfter,
  listLiveCardsForVehicle,
  voidOpenDayRecordForDate,
} from "../queries/day-record.js";
import {
  endDailyLeaseRateRow,
  endDailyLeaseRow,
  findCopyOfLeaseDayException,
  findDailyLeaseAmountInForce,
  findDailyLeaseForBusiness,
  findNewestDailyLeaseRate,
  findLeaseDayExceptionForBusiness,
  insertDailyLease,
  insertDailyLeaseRate,
  insertLeaseDayExceptions,
  listDailyLeaseRatesForLease,
  listLeaseDayExceptionsForLease,
  voidAllocationForDailyLeaseDate,
  voidLeaseDayExceptionRow,
  type DailyLeaseRow,
  type LeaseDayExceptionRow,
} from "../queries/dailyLease.js";
import { findDriverForBusiness } from "../queries/driver.js";
import { releaseExpiredHolds } from "../queries/trip.js";
import { findCurrentVehicleArrangementRow, lockVehicleArrangements } from "../queries/vehicle.js";
import { freeLeaseDaysAfter } from "./lease-closeout.js";
import {
  logUnrestorableDailyLeaseDates,
  restoreDailyLeaseOccupancy,
  type RestoreDailyLeaseOccupancyResult,
} from "./trip.js";

export interface StartDailyLeaseInput {
  businessId: string;
  vehicleId: string;
  driverId: string;
  patternType: "every_day" | "alternate" | "weekdays";
  patternWeekdays?: number[];
  effectiveFrom: BusinessDate;
  effectiveTo?: BusinessDate;
  dailyLeaseAmountMinor: Minor;
  /** Injected — `businessToday()` is the one sanctioned clock read, and it belongs to the handler (IG §4.5). Drives how far the synchronous materialisation below reaches. */
  today: BusinessDate;
  /** GAP-7: attributed on this vehicle's own released expired holds, the same way any other void names who did it. */
  userId: string;
}

export interface StartedDailyLease {
  dailyLeaseId: string;
}

/**
 * F-1.7 / UC-05, one transaction: `daily_lease`, its first `daily_lease_rate`
 * (DM §7), and — since D-9/GAP-88 — the rolling 90-day horizon of
 * `vehicle_day_allocation`/`day_record` rows itself, using the identical
 * write `generate-day-cards` runs nightly. DM §4.1 used to assign that write
 * solely to the cron; a lease started today was invisible to the calendar,
 * the trip-booking conflict check and the lost-days report for up to the
 * ~24 hours until the next run, which is exactly what CLAUDE.md's "no cron
 * is a prerequisite for a user action" forbids. The cron's role is now to
 * extend the horizon forward each night, not to originate the fact.
 */
export async function startDailyLease(
  writer: Writer,
  input: StartDailyLeaseInput,
): Promise<StartedDailyLease> {
  let restoreResult: RestoreDailyLeaseOccupancyResult | undefined;
  try {
    const started = await writer.transaction(async (tx) => {
      // GAP-84/F1: a daily lease is arrangement B, or a vehicle with no current
      // arrangement yet (VehicleOverviewScreen's own `canStartDailyLease` reads
      // exactly this pair) — never A or C. Asked here, under the lock a move
      // takes first (GAP-316): asked any earlier, a move finishing in between
      // would leave a rental vehicle with a daily lease.
      await lockVehicleArrangements(tx, input.vehicleId, "share");
      const current = await findCurrentVehicleArrangementRow(tx, input.businessId, input.vehicleId);
      if (current !== undefined && current.arrangement !== "B") {
        throw new VehicleArrangementMismatchError(
          `This vehicle is configured for arrangement ${current.arrangement}, not a daily lease`,
        );
      }
      // Asked second: when both are wrong it is the vehicle that is named.
      const driver = await findDriverForBusiness(tx, input.businessId, input.driverId);
      if (!driver) throw new NotFoundError("No such driver in this business");

      // GAP-7: this vehicle's own expired holds release before the horizon
      // below claims their dates — the same synchronous-ahead-of-conflict
      // relationship `bookTrip` gives its own booking.
      const releasedHolds = await releaseExpiredHolds(
        tx,
        input.today,
        input.vehicleId,
        input.userId,
      );
      // GAP-7/GAP-146: undo any calendar hole the just-released hold(s)
      // left in whatever daily lease was current on this vehicle before
      // this new one, backfilling from wherever each hold actually started
      // rather than only from `input.today`.
      restoreResult = await restoreDailyLeaseOccupancy(tx, releasedHolds.affected, input.today);

      const dailyLeaseId = newId();
      const effectiveTo = input.effectiveTo ?? null;
      await insertDailyLease(tx, {
        id: dailyLeaseId,
        businessId: input.businessId,
        vehicleId: input.vehicleId,
        driverId: input.driverId,
        patternType: input.patternType,
        ...(input.patternWeekdays !== undefined ? { patternWeekdays: input.patternWeekdays } : {}),
        effectiveFrom: input.effectiveFrom,
        ...(input.effectiveTo !== undefined ? { effectiveTo: input.effectiveTo } : {}),
      });

      await insertDailyLeaseRate(tx, {
        id: newId(),
        dailyLeaseId,
        dailyLeaseAmountMinor: input.dailyLeaseAmountMinor,
        effectiveFrom: input.effectiveFrom,
      });

      const openPeriod = (await findOpenPeriodRow(tx, input.businessId)) ?? null;
      await materializeDailyLeaseHorizon(
        tx,
        {
          id: dailyLeaseId,
          businessId: input.businessId,
          vehicleId: input.vehicleId,
          driverId: input.driverId,
          patternType: input.patternType,
          patternWeekdays: input.patternWeekdays ?? null,
          effectiveFrom: input.effectiveFrom,
          effectiveTo,
        },
        openPeriod,
        input.today,
      );

      return { dailyLeaseId };
    });
    if (restoreResult) {
      logUnrestorableDailyLeaseDates(restoreResult, {
        businessId: input.businessId,
        reason: "hold_expired_on_daily_lease_start",
      });
    }
    return started;
  } catch (err) {
    if (isExclusionViolation(err, "daily_lease_vehicle_id_daterange_excl")) {
      throw new DailyLeaseOverlapsError();
    }
    throw err;
  }
}

/** GAP-293: a last day agreed ahead is not an end. The lease has ended once that day has passed. */
function refuseIfEnded(lease: DailyLeaseRow, today: BusinessDate): void {
  if (lease.effectiveTo !== null && lease.effectiveTo < today) {
    throw new ValidationError("This daily lease has already ended");
  }
}

/** A change dated past the agreed last day would apply to no day at all. */
function refuseAfterLastDay(lease: DailyLeaseRow, date: BusinessDate): void {
  if (lease.effectiveTo !== null && date > lease.effectiveTo) {
    throw new ValidationError(
      "That date is after this daily lease's last day — choose a date on or before it",
    );
  }
}

/** GAP-315: the amount a change answers with, read once the change is made, because it can move the last day. */
async function amountInForce(tx: Tx, dailyLeaseId: string, today: BusinessDate): Promise<bigint> {
  const amount = await findDailyLeaseAmountInForce(tx, dailyLeaseId, today);
  if (amount === undefined) throw new NotFoundError("No amount is in force for this daily lease");
  return amount;
}

export interface ChangeDailyLeaseDriverInput {
  businessId: string;
  dailyLeaseId: string;
  newDriverId: string;
  effectiveFrom: BusinessDate;
  /** Injected — `businessToday()` (IG §4.5). Same D-9/GAP-88 materialisation as `startDailyLease`: the reassigned daily lease is a new `daily_lease` row and would otherwise be just as invisible until the next cron run. */
  today: BusinessDate;
  /** GAP-118: attributed on the old lease's voided allocations/day-records the same way every other void trio is (CLAUDE.md → Writes: append-only, an actor recorded). */
  userId: string;
}

export interface ChangedDailyLeaseDriver {
  id: string;
  vehicleId: string;
  driverId: string;
  patternType: "every_day" | "alternate" | "weekdays";
  patternWeekdays: number[] | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  dailyLeaseAmountMinor: bigint;
}

/**
 * F-4.7/UC-36/GAP-62, one transaction: "new driver from a date; previous
 * assignment ends." The row is never overwritten (CLAUDE.md → Writes) — the
 * current row's `effective_to` is closed the day before, and a fresh
 * `daily_lease` opens on `effectiveFrom`, carrying the pattern and the dated
 * amounts forward unchanged (F-4.7 names only the driver and the date), and
 * the agreed last day if there is one (GAP-293). History stays attached to whoever was actually driving:
 * `day_record` carries its own `driver_id`, so nothing here needs to touch
 * past rows. ⚑ The skipped days from `effectiveFrom` on go with the vehicle
 * (GAP-312): the old lease keeps its own records of them. The close must land before the new row's `INSERT` — the
 * exclusion constraint is not deferred, so the old range has to stop
 * overlapping first (contrast `assert_shares_total`, which is).
 */
export async function changeDailyLeaseDriver(
  writer: Writer,
  input: ChangeDailyLeaseDriverInput,
): Promise<ChangedDailyLeaseDriver> {
  try {
    return await writer.transaction(async (tx) => {
      const current = await findDailyLeaseForBusiness(
        tx,
        input.businessId,
        input.dailyLeaseId,
        true,
      );
      if (!current) throw new NotFoundError("No such daily lease in this business");
      refuseIfEnded(current, input.today);
      if (input.effectiveFrom <= current.effectiveFrom) {
        throw new ValidationError("effectiveFrom must be after this assignment's own start date");
      }
      refuseAfterLastDay(current, input.effectiveFrom);

      const closesOn = addDays(input.effectiveFrom, -1);
      await endDailyLeaseRow(tx, input.dailyLeaseId, closesOn);

      // GAP-118: the old lease's future occupancy and cards, freed before the
      // new lease's own materialisation below — a day the old lease still has
      // reserved is not the new lease's, and it would skip every one of them.
      await freeLeaseDaysAfter(
        tx,
        input.dailyLeaseId,
        closesOn,
        "Daily lease driver changed",
        input.userId,
      );

      const newDailyLeaseId = newId();
      await insertDailyLease(tx, {
        id: newDailyLeaseId,
        businessId: input.businessId,
        vehicleId: current.vehicleId,
        driverId: input.newDriverId,
        patternType: current.patternType,
        ...(current.patternWeekdays !== null ? { patternWeekdays: current.patternWeekdays } : {}),
        effectiveFrom: input.effectiveFrom,
        ...(current.effectiveTo !== null ? { effectiveTo: current.effectiveTo } : {}),
      });
      // Each amount for the days it was agreed for. The change can be dated
      // before the last amount change, and one amount from `effectiveFrom` on
      // would ask for the new figure on days agreed at the old one.
      for (const agreed of await listDailyLeaseRatesForLease(tx, input.dailyLeaseId)) {
        if (agreed.effectiveTo !== null && agreed.effectiveTo < input.effectiveFrom) continue;
        await insertDailyLeaseRate(tx, {
          id: newId(),
          dailyLeaseId: newDailyLeaseId,
          dailyLeaseAmountMinor: agreed.dailyLeaseAmountMinor,
          effectiveFrom:
            agreed.effectiveFrom < input.effectiveFrom ? input.effectiveFrom : agreed.effectiveFrom,
          effectiveTo: agreed.effectiveTo,
        });
      }

      // GAP-312: before the cards are made below, or each of these days would
      // get one. A skip or an undo waits for this lease (`forUpdate` above), so
      // none is missed.
      const skipped = (await listLeaseDayExceptionsForLease(tx, input.dailyLeaseId)).filter(
        ({ exceptionDate }) =>
          exceptionDate >= input.effectiveFrom &&
          (current.effectiveTo === null || exceptionDate <= current.effectiveTo),
      );
      // GAP-341: a skip saved over a day the vehicle ran, before that was
      // refused, says something untrue. It is left behind, not carried on.
      const lastSkipped = skipped[0]?.exceptionDate;
      const cards =
        lastSkipped === undefined
          ? []
          : await listLiveCardsForVehicle(
              tx,
              input.businessId,
              current.vehicleId,
              input.effectiveFrom,
              lastSkipped,
            );
      const ranOn = (date: string) =>
        cardThatRan(cards.filter((card) => card.businessDate === date)) !== undefined;
      await insertLeaseDayExceptions(
        tx,
        skipped
          .filter(({ exceptionDate }) => !ranOn(exceptionDate))
          .map(({ id: copiedFromId, exceptionDate, reason }) => ({
            id: newId(),
            businessId: input.businessId,
            dailyLeaseId: newDailyLeaseId,
            exceptionDate,
            copiedFromId,
            ...(reason !== null ? { reason } : {}),
            createdBy: input.userId,
          })),
      );

      const openPeriod = (await findOpenPeriodRow(tx, input.businessId)) ?? null;
      await materializeDailyLeaseHorizon(
        tx,
        {
          id: newDailyLeaseId,
          businessId: input.businessId,
          vehicleId: current.vehicleId,
          driverId: input.newDriverId,
          patternType: current.patternType,
          patternWeekdays: current.patternWeekdays,
          effectiveFrom: input.effectiveFrom,
          effectiveTo: current.effectiveTo,
        },
        openPeriod,
        input.today,
      );

      const dailyLeaseAmountMinor = await amountInForce(tx, newDailyLeaseId, input.today);
      return {
        id: newDailyLeaseId,
        vehicleId: current.vehicleId,
        driverId: input.newDriverId,
        patternType: current.patternType,
        patternWeekdays: current.patternWeekdays,
        effectiveFrom: input.effectiveFrom,
        effectiveTo: current.effectiveTo,
        dailyLeaseAmountMinor,
      };
    });
  } catch (err) {
    if (isExclusionViolation(err, "daily_lease_vehicle_id_daterange_excl")) {
      throw new DailyLeaseOverlapsError();
    }
    throw err;
  }
}

export interface EndDailyLeaseInput {
  businessId: string;
  dailyLeaseId: string;
  effectiveTo: BusinessDate;
  /** Injected — `businessToday()` belongs to the handler (IG §4.5). Decides whether an agreed last day is still to come. */
  today: BusinessDate;
  /** GAP-118's own actor, on this close's own void trio (CLAUDE.md → Writes: append-only, an actor recorded). */
  userId: string;
}

export type EndedDailyLease = ChangedDailyLeaseDriver;

/**
 * F-4.8/UC-101/GAP-25, one transaction: **distinct from F-4.7** — nothing
 * replaces this assignment, so there is no new `daily_lease` row to open
 * behind it, only the same GAP-118 close-out `changeDailyLeaseDriver` and
 * `changeVehicleArrangement` already both make on their own way off B.
 * **INV-37**: no check against the driver's own balance — F-1.11's archive
 * refusal (INV-35) protects against a driver dropping out of every list
 * with a due left open behind him; ending an assignment hides nothing, so
 * there is nothing that guard would be protecting here (W-62).
 *
 * GAP-264: a lease agreed with a last day still to come can be ended sooner.
 * Refusing every lease that had one left no way to end it early, and so no
 * way to archive its vehicle until that day. Only ever sooner: the days past
 * the agreed end were never carded, and may belong to somebody else by now.
 */
export async function endDailyLease(
  writer: Writer,
  input: EndDailyLeaseInput,
): Promise<EndedDailyLease> {
  return await writer.transaction(async (tx) => {
    // Locked, so of two people ending it at once the second reads the first's date.
    const current = await findDailyLeaseForBusiness(tx, input.businessId, input.dailyLeaseId, true);
    if (!current) throw new NotFoundError("No such daily lease in this business");
    refuseIfEnded(current, input.today);
    if (current.effectiveTo !== null) {
      if (input.effectiveTo >= current.effectiveTo) {
        throw new ValidationError(
          "This daily lease already has a last day — it can only be moved to an earlier one",
        );
      }
    }
    if (input.effectiveTo < current.effectiveFrom) {
      throw new ValidationError("effectiveTo must not be before this assignment's own start date");
    }

    await endDailyLeaseRow(tx, input.dailyLeaseId, input.effectiveTo);

    // GAP-118: the same freeing `changeDailyLeaseDriver` makes on its own
    // close-and-reopen, here with nothing reopening behind it — an idle
    // vehicle's own future occupancy and cards must not stand for a lease
    // that no longer runs.
    await freeLeaseDaysAfter(
      tx,
      input.dailyLeaseId,
      input.effectiveTo,
      "Daily lease ended",
      input.userId,
    );
    // With or without a last day agreed: the recorded day would be left outside
    // its own lease. After the freeing, which waits for a day being confirmed
    // at this moment (GAP-292).
    if (await hasRecordedDayAfter(tx, input.dailyLeaseId, input.effectiveTo)) {
      throw new ValidationError(
        "A day after that one is already recorded on this daily lease — choose a later last day",
      );
    }

    return {
      id: current.id,
      vehicleId: current.vehicleId,
      driverId: current.driverId,
      patternType: current.patternType,
      patternWeekdays: current.patternWeekdays,
      effectiveFrom: current.effectiveFrom,
      effectiveTo: input.effectiveTo,
      dailyLeaseAmountMinor: await amountInForce(tx, current.id, input.today),
    };
  });
}

export interface ChangeDailyLeaseRateInput {
  businessId: string;
  dailyLeaseId: string;
  dailyLeaseAmountMinor: Minor;
  /** UC-32: editable, not defaulted to today — a catch-up week's own rate change usually took effect days ago. */
  effectiveFrom: BusinessDate;
  /** Injected — `businessToday()` belongs to the handler (IG §4.5). Decides whether an agreed last day has passed. */
  today: BusinessDate;
}

export interface ChangedDailyLeaseRate {
  dailyLeaseId: string;
  dailyLeaseAmountMinor: bigint;
  effectiveFrom: string;
}

/**
 * F-4.3/UC-32/GAP-2, one transaction: the `daily_lease_rate` sibling of
 * `changeDailyLeaseDriver` — closes the currently open rate the day before
 * and opens a new one from `effectiveFrom`, the identical close-then-insert
 * shape applied to DM §7's other exclusion constraint. Past days keep their
 * own figure (`day_record.expected_minor` is a snapshot, and `confirmDay`
 * only ever reads today's `daily_lease_rate` state going forward from here);
 * **future cards use the new one** re-prices every already-materialised but
 * unconfirmed card in the same transaction — without it, a card generated
 * under the old rate would sit showing a stale expected amount until
 * `confirmDay`'s own per-date resolution quietly corrected it at the moment
 * of confirming, which is exactly the "confident wrong number" CLAUDE.md
 * warns against.
 */
export async function changeDailyLeaseRate(
  writer: Writer,
  input: ChangeDailyLeaseRateInput,
): Promise<ChangedDailyLeaseRate> {
  return await writer.transaction(async (tx) => {
    const lease = await findDailyLeaseForBusiness(tx, input.businessId, input.dailyLeaseId, true);
    if (!lease) throw new NotFoundError("No such daily lease in this business");
    refuseIfEnded(lease, input.today);
    refuseAfterLastDay(lease, input.effectiveFrom);

    const newest = await findNewestDailyLeaseRate(tx, input.dailyLeaseId);
    if (!newest) throw new NotFoundError("No amount is agreed for this daily lease");
    if (input.effectiveFrom <= newest.effectiveFrom) {
      throw new ValidationError(
        `A daily lease amount is already agreed from ${newest.effectiveFrom} — choose a later date`,
      );
    }

    const closesOn = addDays(input.effectiveFrom, -1);
    await endDailyLeaseRateRow(tx, input.dailyLeaseId, closesOn);
    await insertDailyLeaseRate(tx, {
      id: newId(),
      dailyLeaseId: input.dailyLeaseId,
      dailyLeaseAmountMinor: input.dailyLeaseAmountMinor,
      effectiveFrom: input.effectiveFrom,
    });
    await repriceFutureOpenDayRecords(
      tx,
      input.dailyLeaseId,
      input.effectiveFrom,
      input.dailyLeaseAmountMinor,
    );

    return {
      dailyLeaseId: input.dailyLeaseId,
      dailyLeaseAmountMinor: input.dailyLeaseAmountMinor,
      effectiveFrom: input.effectiveFrom,
    };
  });
}

export interface CreateLeaseDayExceptionInput {
  businessId: string;
  dailyLeaseId: string;
  exceptionDate: BusinessDate;
  reason?: string;
  userId: string;
}

/**
 * F-1.7/GAP-20: skip an individual date. If a card was already generated
 * for it (P13's rolling horizon runs ahead of any single day's own skip
 * decision), voids that card and its allocation in the same transaction —
 * the same GAP-118 reasoning that a fact changing frees what was
 * materialised on the old one, applied here to "this date turned out not
 * to be worked" rather than "the assignment ended." A day already
 * *confirmed* is a real event and refuses outright: an exception only ever
 * stops a card from being generated, never un-happens one (UC-96 owns that
 * correction instead). So does a day the vehicle ran under another daily lease
 * (GAP-341): after a driver change dated back the day is still the first
 * driver's (F-4.7), and a confirm refuses it in the same words. "Did not run"
 * there is no answer for this driver, so that day can still be skipped.
 *
 * The card is read again inside the transaction rather than reusing a
 * pre-transaction lookup — a concurrent `confirmDay` between the two would
 * otherwise leave `voidOpenDayRecordForDate`'s `state = 'open'` guard
 * matching nothing while the exception still got inserted, a day that is
 * both confirmed and marked skipped (exactly what the lost-day denominator
 * can't tolerate). `voidOpenDayRecordForDate` returning nothing here means
 * exactly that race was lost, so the whole write is refused rather than
 * inserting the exception half-anchored.
 *
 * The lease is read there too, and locked (GAP-312): a driver change finishing
 * just before would leave the skip on the lease it ended, where it stops
 * nothing. Lease, then reservation, then card: the order every change to a
 * daily lease takes them in.
 */
export async function createLeaseDayException(
  writer: Writer,
  input: CreateLeaseDayExceptionInput,
): Promise<LeaseDayExceptionRow> {
  const id = newId();
  try {
    await writer.transaction(async (tx) => {
      const lease = await findDailyLeaseForBusiness(tx, input.businessId, input.dailyLeaseId, true);
      if (!lease) throw new NotFoundError("No such daily lease in this business");
      // Saved, it would skip nothing: the day is another lease's, or nobody's.
      refuseAfterLastDay(lease, input.exceptionDate);

      // The reservation next, card or no card, and before the card is read
      // (GAP-276): anything making or confirming this day's card holds a lock
      // on it, so this waits for them and then sees what they did.
      await voidAllocationForDailyLeaseDate(
        tx,
        input.dailyLeaseId,
        input.exceptionDate,
        "Day individually skipped",
        input.userId,
      );
      const card = await findDayRecordByLeaseAndDate(tx, input.dailyLeaseId, input.exceptionDate);
      const live = card !== undefined && card.voidedAt === null;
      if (live && card.state !== "open") {
        throw new LeaseDayAlreadyConfirmedError();
      }
      if (live && card.state === "open") {
        const voided = await voidOpenDayRecordForDate(
          tx,
          input.dailyLeaseId,
          input.exceptionDate,
          "Day individually skipped",
          input.userId,
        );
        if (!voided) throw new LeaseDayAlreadyConfirmedError();
      }
      const cards = await listLiveCardsForVehicle(
        tx,
        input.businessId,
        lease.vehicleId,
        input.exceptionDate,
        input.exceptionDate,
      );
      if (cardThatRan(cards)) throw new DayAlreadyRecordedError(input.exceptionDate);
      await insertLeaseDayExceptions(tx, [
        {
          id,
          businessId: input.businessId,
          dailyLeaseId: input.dailyLeaseId,
          exceptionDate: input.exceptionDate,
          ...(input.reason !== undefined ? { reason: input.reason } : {}),
          createdBy: input.userId,
        },
      ]);
    });
  } catch (err) {
    if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
    if (isUniqueViolation(err, "lease_day_exception_daily_lease_id_exception_date_key")) {
      throw new LeaseDayAlreadyExceptedError();
    }
    throw err;
  }

  return {
    id,
    businessId: input.businessId,
    dailyLeaseId: input.dailyLeaseId,
    exceptionDate: input.exceptionDate,
    reason: input.reason ?? null,
    voidedAt: null,
  };
}

export interface VoidLeaseDayExceptionInput {
  businessId: string;
  dailyLeaseId: string;
  exceptionId: string;
  reason: string;
  userId: string;
}

/**
 * F-1.7/GAP-20: un-skip. The day becomes one nobody has answered again: the
 * card the skip voided stays voided, and stops counting as the day's card the
 * moment this commits (`VOIDED_BY_A_SKIP_SINCE_UNDONE`, GAP-281). Nothing is
 * made here. Opening Home, the nightly job or a confirm makes a fresh card
 * beside the voided one, as for any day without one (F-4.2).
 *
 * GAP-312: until a driver change agreed ahead takes effect, the vehicle's
 * screen still shows the lease it ends, and the day skipped there may already
 * be the next driver's. Undoing it undoes the carried skip as well, or the
 * person would undo it and the day would stay skipped. ⚑ Each copy takes the
 * same reason and name: it is one person's one decision.
 *
 * GAP-337: only the copies, each found from the one before. Each lease is
 * locked before its skip's copy is looked for, so a driver change under way on
 * it has either made the copy or will find the skip undone. A copy is always on
 * a lease that starts later, so the locks are taken first to start first (DM
 * §4.1). A copy already undone is left as it is and ends the walk: whoever undid
 * it undid those after it.
 */
export async function voidLeaseDayException(
  writer: Writer,
  input: VoidLeaseDayExceptionInput,
): Promise<{ voidedAt: string }> {
  const existing = await findLeaseDayExceptionForBusiness(
    writer,
    input.businessId,
    input.exceptionId,
  );
  if (!existing || existing.dailyLeaseId !== input.dailyLeaseId) {
    throw new NotFoundError("No such exception on this daily lease");
  }
  if (existing.voidedAt !== null) throw new LeaseDayExceptionAlreadyVoidedError();

  // The WHERE guard in voidLeaseDayExceptionRow makes a losing race against
  // a concurrent void return undefined here rather than clobbering the
  // winner's own reason/actor — the same shape voidCapitalContribution uses.
  const voided = await writer.transaction(async (tx) => {
    const lease = await findDailyLeaseForBusiness(tx, input.businessId, input.dailyLeaseId, true);
    if (!lease) throw new NotFoundError("No such daily lease in this business");
    const by = { voidedReason: input.reason, voidedBy: input.userId };
    const row = await voidLeaseDayExceptionRow(tx, input.exceptionId, by);
    let undone = row && input.exceptionId;
    while (undone !== undefined) {
      const copy = await findCopyOfLeaseDayException(tx, undone);
      if (!copy) break;
      await findDailyLeaseForBusiness(tx, input.businessId, copy.dailyLeaseId, true);
      undone = (await voidLeaseDayExceptionRow(tx, copy.id, by)) && copy.id;
    }
    return row;
  });
  if (!voided) throw new LeaseDayExceptionAlreadyVoidedError();
  return voided;
}

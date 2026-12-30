import { addDays, newId, type BusinessDate } from "@fleetsettle/shared";
import type { Reader, Tx, Writer } from "../db/client.js";
import {
  isDatedAfterVehicleArchivedViolation,
  isPartyArchivedViolation,
  isPeriodClosedViolation,
  isVehicleArchivedViolation,
} from "../db/pg-error.js";
import { findOpenPeriodRow } from "../queries/accounting-period.js";
import { listDailyLeaseRatesForLease, type DailyLeaseRateRow } from "../queries/dailyLease.js";
import {
  insertAllocationDaysIdempotent,
  insertDayRecordsIdempotent,
  listActiveDailyLeasesForCalendar,
  listActiveLeasesForCalendar,
  listAllocatedDatesForVehicles,
  listArchivedDailyLeasesForCount,
  lockDailyLeaseEnd,
  lockDayHolders,
  readLeaseDayFacts,
  type ActiveDailyLeaseForCalendar,
  type NewDayRecordForCron,
} from "../queries/scheduled.js";
import type { NewAllocationDay } from "../queries/trip.js";
import { planLeaseDays } from "./day-card-plan.js";

/**
 * GAP-179/B29: the "this vehicle has no allocated days in the window" case,
 * shared rather than re-allocated per lease.
 *
 * The first version wrapped this in `Object.freeze` and claimed that stopped
 * a caller writing into it. **That claim was false** — `Object.freeze` seals
 * an object's *properties*, and a `Set`'s contents live in internal slots, so
 * `.add()` on a frozen `Set` succeeds silently (verified, not reasoned:
 * `Object.freeze(new Set()).add("x")` returns a set of size 1). Caught by
 * Copilot on PR #120.
 *
 * The `ReadonlySet<string>` type is what actually prevents it, at compile
 * time, and it was already doing that work alone. The freeze is gone rather
 * than kept as harmless decoration: a guard that does nothing is worse than
 * no guard, because the next reader trusts it.
 */
const EMPTY_DATES: ReadonlySet<string> = new Set<string>();

/** Exported for `restoreDailyLeaseOccupancy` (trip.ts), which must pass its own explicit `from` and therefore also `horizonDays` — JS has no way to skip a positional parameter. */
export const HORIZON_DAYS = 90;

function resolveRateForDate(rates: DailyLeaseRateRow[], date: string): bigint | undefined {
  return rates.find(
    (r) => r.effectiveFrom <= date && (r.effectiveTo === null || r.effectiveTo >= date),
  )?.dailyLeaseAmountMinor;
}

export interface GenerateDayCardsResult {
  allocationsCreated: number;
  dayRecordsCreated: number;
  /** GAP-276: of those, cards for days before today. Not zero means an earlier run missed them. */
  pastDayRecordsCreated: number;
  /** One unit (a lease or a daily lease) failing must not take the whole run down — collected rather than thrown. */
  errors: { sourceType: "lease" | "daily_lease"; sourceId: string; message: string }[];
}

export interface MaterializeDailyLeaseHorizonResult {
  allocationsCreated: number;
  dayRecordsCreated: number;
  pastDayRecordsCreated: number;
  /**
   * GAP-146/REV-2026-08-19-02: operating days in range that have no card and
   * cannot be given one here, because the date falls *before*
   * `openPeriod.periodStart` — an already-closed period — or because there is
   * no open period at all (one that has never opened its first), or no rate
   * covers it. `assert_period_open()` only checks whether the row's *named*
   * period is closed, never whether the row's own `business_date` actually
   * falls inside it, so stamping one of these with the open period's id would
   * silently move a closed month's day into the currently open one. Left
   * unposted instead, and reported here rather than dropped. A date *after*
   * `periodEnd` is not one of these: its card is made when its month opens.
   */
  unrestorableDayRecordDates: BusinessDate[];
}

type OpenPeriod = { id: string; periodStart: string; periodEnd: string };

/**
 * GAP-276: cards reach back to the start of the open month, not only forward
 * from today, so a day any earlier run missed gets its card on the next one.
 */
function openMonthStart(openPeriod: OpenPeriod | null, today: BusinessDate): BusinessDate {
  return openPeriod !== null && openPeriod.periodStart < today
    ? (openPeriod.periodStart as BusinessDate)
    : today;
}

/**
 * D-9/GAP-88: the write shared by `generate-day-cards`'s own daily-lease pass
 * (below), `startDailyLease`/`changeDailyLeaseDriver`'s synchronous call, and
 * since GAP-276 opening Home and closing a month — every day the lease
 * operates on (`planLeaseDays`) from `from` to the lesser of `effectiveTo` and
 * the rolling horizon, reserved if nobody has it, with a `day_record` for the
 * portion inside the currently open period. One bulk insert per table, not a
 * per-day query (Worker CPU is bounded per invocation), in one transaction.
 *
 * **Whether a day is reserved and whether it has a card are two questions**
 * (GAP-276). A lease reserves 90 days ahead, but a card needs an open month to
 * post to, so most days are reserved months before their card can exist.
 *
 * `from` is a separate parameter from `today` (GAP-146): `today` still
 * anchors the horizon's *far* end (`addDays(today, horizonDays - 1)`), but
 * `restoreDailyLeaseOccupancy` needs to reach *earlier* than today to
 * backfill whatever a hold or a cancelled trip freed, without moving where
 * the horizon itself ends.
 */
export async function materializeDailyLeaseHorizon(
  writer: Writer | Tx,
  listed: ActiveDailyLeaseForCalendar,
  openPeriod: OpenPeriod | null,
  today: BusinessDate,
  horizonDays: number = HORIZON_DAYS,
  from: BusinessDate = openMonthStart(openPeriod, today),
): Promise<MaterializeDailyLeaseHorizonResult> {
  const horizonEnd = addDays(today, horizonDays - 1);

  // A savepoint when the caller already has a transaction open.
  return await writer.transaction(async (tx) => {
    // The earlier of the two ends: the lease may have been ended since it was
    // listed, and a caller may ask for less than all of it (GAP-264 stops at
    // the day the vehicle was archived).
    const stored = await lockDailyLeaseEnd(tx, listed.id);
    const storedEnd = stored?.effectiveTo ?? null;
    const effectiveTo =
      storedEnd === null || (listed.effectiveTo !== null && listed.effectiveTo < storedEnd)
        ? listed.effectiveTo
        : storedEnd;
    const dailyLease = { ...listed, effectiveTo };
    const rangeEnd =
      effectiveTo !== null && effectiveTo < horizonEnd ? (effectiveTo as BusinessDate) : horizonEnd;
    if (stored === undefined || rangeEnd < from) {
      return {
        allocationsCreated: 0,
        dayRecordsCreated: 0,
        pastDayRecordsCreated: 0,
        unrestorableDayRecordDates: [],
      };
    }

    // Read under the lock an amount change waits for, so a card is never made
    // at an amount that has just been changed.
    const rates = await listDailyLeaseRatesForLease(tx, dailyLease.id);
    const facts = await readLeaseDayFacts(tx, [dailyLease], from, rangeEnd);
    const plan = planLeaseDays(dailyLease, facts, from, rangeEnd);

    const cardRates = new Map<BusinessDate, bigint>();
    const unrestorableDayRecordDates: BusinessDate[] = [];
    for (const d of plan.needsCard) {
      if (openPeriod !== null && d >= openPeriod.periodStart && d <= openPeriod.periodEnd) {
        const rateMinor = resolveRateForDate(rates, d);
        // L-6, 31 Aug 2026: an open period covers this date but no rate does.
        // `changeDailyLeaseRate` is gapless inside its own transaction, so
        // this is latent, not live, today; reported rather than dropped, so a
        // second writer of `daily_lease_rate.effective_to` that *can* leave a
        // gap shows itself here.
        if (rateMinor !== undefined) cardRates.set(d, rateMinor);
        else unrestorableDayRecordDates.push(d);
      } else if (d < today && (openPeriod === null || d < openPeriod.periodStart)) {
        unrestorableDayRecordDates.push(d);
      }
    }

    await insertAllocationDaysIdempotent(
      tx,
      plan.toReserve.map((d): NewAllocationDay => ({
        id: newId(),
        businessId: dailyLease.businessId,
        vehicleId: dailyLease.vehicleId,
        businessDate: d,
        arrangement: "B",
        sourceType: "daily_lease",
        sourceId: dailyLease.id,
      })),
    );

    // The plan was read without a lock. A trip booked since then has the day
    // now, and these are the days that are still this lease's.
    const holders = await lockDayHolders(tx, dailyLease.vehicleId, [...cardRates.keys()]);
    const dayRecords = holders
      .filter((h) => h.isHold || h.sourceId === dailyLease.id)
      .flatMap(({ businessDate }): NewDayRecordForCron[] => {
        const expectedMinor = cardRates.get(businessDate as BusinessDate);
        if (openPeriod === null || expectedMinor === undefined) return [];
        return [
          {
            id: newId(),
            businessId: dailyLease.businessId,
            dailyLeaseId: dailyLease.id,
            vehicleId: dailyLease.vehicleId,
            driverId: dailyLease.driverId,
            businessDate,
            expectedMinor,
            postedPeriodId: openPeriod.id,
          },
        ];
      });
    await insertDayRecordsIdempotent(tx, dayRecords);

    return {
      allocationsCreated: plan.toReserve.length,
      dayRecordsCreated: dayRecords.length,
      pastDayRecordsCreated: dayRecords.filter((r) => r.businessDate < today).length,
      unrestorableDayRecordDates,
    };
  });
}

/**
 * One running lease brought up to date, for the callers that go over many.
 * A driver or vehicle archived since the leases were listed is refused by the
 * archive guards (0031, and 0044 with GAP-264); such a lease earns no more
 * cards (GAP-178), so that is "nothing to do". So is a month closed since it
 * was read: the close made its cards itself. Starting a lease does not come
 * through here: there the refusal is the answer.
 */
async function bringLeaseUpToDate(
  writer: Writer | Tx,
  dailyLease: ActiveDailyLeaseForCalendar,
  openPeriod: OpenPeriod | null,
  today: BusinessDate,
  horizonDays: number,
): Promise<Pick<
  MaterializeDailyLeaseHorizonResult,
  "allocationsCreated" | "dayRecordsCreated" | "pastDayRecordsCreated"
> | null> {
  try {
    return await materializeDailyLeaseHorizon(writer, dailyLease, openPeriod, today, horizonDays);
  } catch (err) {
    if (
      isPartyArchivedViolation(err) ||
      isPeriodClosedViolation(err) ||
      isVehicleArchivedViolation(err) ||
      isDatedAfterVehicleArchivedViolation(err)
    ) {
      return null;
    }
    throw err;
  }
}

/** A card not made is a gap the close checklist counts, so it is logged here and never fails what the person asked for. */
function logCardsNotMade(businessId: string, err: unknown, dailyLeaseId?: string): void {
  // eslint-disable-next-line no-console -- IG §3.4's sanctioned exception, the same shape logUnrestorableDailyLeaseDates (trip.ts) carries: a structured operational fact, never a request body.
  console.log(
    JSON.stringify({
      level: "error",
      event: "day_cards_not_made",
      businessId,
      ...(dailyLeaseId !== undefined ? { dailyLeaseId } : {}),
      error: err instanceof Error ? err.message : String(err),
    }),
  );
}

/**
 * Every daily lease of one business, up to date, for the paths a person takes
 * (F-4.2, F-9.1). **Never throws**: each lease has its own transaction, so one
 * that fails is logged and hides neither the others nor the answer the person
 * is waiting for. That is why it takes a `Writer` and not a `Tx`.
 */
export async function fillDayCardsForBusiness(
  writer: Writer,
  businessId: string,
  openPeriod: OpenPeriod,
  today: BusinessDate,
): Promise<void> {
  let dailyLeases: ActiveDailyLeaseForCalendar[] = [];
  try {
    dailyLeases = await listActiveDailyLeasesForCalendar(writer, today, businessId);
  } catch (err) {
    logCardsNotMade(businessId, err);
  }
  for (const dailyLease of dailyLeases) {
    try {
      await bringLeaseUpToDate(writer, dailyLease, openPeriod, today, HORIZON_DAYS);
    } catch (err) {
      logCardsNotMade(businessId, err, dailyLease.id);
    }
  }
}

export interface DaysWithoutCard {
  needsCard: number;
  voidedCardOnly: number;
}

/**
 * GAP-276: days of the open month, up to today, that a daily lease operated on
 * and that have no live card. `withArchived` adds those of an archived driver
 * or vehicle, which can have no card made but are still unanswered (F-9.1).
 */
export async function countDaysWithoutCard(
  db: Reader | Writer | Tx,
  businessId: string,
  openPeriod: OpenPeriod,
  today: BusinessDate,
  { withArchived = false } = {},
): Promise<DaysWithoutCard> {
  const from = openPeriod.periodStart as BusinessDate;
  const to = openPeriod.periodEnd < today ? (openPeriod.periodEnd as BusinessDate) : today;
  const none = { needsCard: 0, voidedCardOnly: 0 };
  if (to < from) return none;
  const leases = await listActiveDailyLeasesForCalendar(db, today, businessId);
  if (withArchived) leases.push(...(await listArchivedDailyLeasesForCount(db, businessId, from)));
  const facts = await readLeaseDayFacts(db, leases, from, to);
  return leases.reduce((sum, dailyLease) => {
    const plan = planLeaseDays(dailyLease, facts, from, to);
    return {
      needsCard: sum.needsCard + plan.needsCard.length,
      voidedCardOnly: sum.voidedCardOnly + plan.voidedCardOnly.length,
    };
  }, none);
}

/**
 * F-4.2: "a week of missing cards is generated on demand when the week is
 * opened". What a person is about to read as "nothing waiting" is made true
 * first, so a night the job failed is invisible to them (CLAUDE.md → Writes).
 * Reads only, unless something is missing. **Never throws**: this is tidying up
 * ahead of a read, and the read must still answer with what there is.
 */
export async function fillMissingDayCards(
  reader: Reader,
  writer: Writer,
  businessId: string,
  today: BusinessDate,
): Promise<void> {
  try {
    const openPeriod = await findOpenPeriodRow(reader, businessId);
    if (!openPeriod) return;
    const { needsCard } = await countDaysWithoutCard(reader, businessId, openPeriod, today);
    if (needsCard > 0) await fillDayCardsForBusiness(writer, businessId, openPeriod, today);
  } catch (err) {
    logCardsNotMade(businessId, err);
  }
}

/**
 * P13/`generate-day-cards` (TS §4), plus arrangement A's own calendar
 * extension that DM §4.1 assigns to "the same cron that rolls billing
 * periods." Both were left undone at P2 (TRACKER.md), which is why INV-1 has
 * never been enforced for a lease or a daily lease — only a trip (P6) writes
 * its own `vehicle_day_allocation` at booking.
 *
 * Arrangement A gets allocation rows only, through `end_date` or the rolling
 * horizon. Arrangement B gets allocation rows across the **same** full
 * horizon (so a lease booked far out still collides correctly, DM §4.1's own
 * example), but a paired `day_record` only for the portion inside the
 * business's own currently open accounting period — `day_record.posted_period_id`
 * is `NOT NULL`, and periods are opened one at a time by an explicit close
 * (P9), so a date 60 days out may simply have nowhere to post yet. That
 * portion of the horizon gets its allocation row now and its day_record once
 * the period that covers it has opened: from the close itself, or a later run.
 */
export async function generateDayCards(
  writer: Writer,
  today: BusinessDate,
  horizonDays: number = HORIZON_DAYS,
): Promise<GenerateDayCardsResult> {
  // `horizonDays` dates in total, today included — addDays(today, horizonDays)
  // would be one day too many (an N+1-day inclusive range).
  const horizonEnd = addDays(today, horizonDays - 1);
  let allocationsCreated = 0;
  let dayRecordsCreated = 0;
  let pastDayRecordsCreated = 0;
  const errors: GenerateDayCardsResult["errors"] = [];
  const openPeriodCache = new Map<string, OpenPeriod | null>();

  async function openPeriodFor(businessId: string) {
    let cached = openPeriodCache.get(businessId);
    if (cached === undefined) {
      const row = await findOpenPeriodRow(writer, businessId);
      cached = row ?? null;
      openPeriodCache.set(businessId, cached);
    }
    return cached;
  }

  const activeLeases = await listActiveLeasesForCalendar(writer);
  // GAP-179/B29: one read for every leased vehicle, not one per lease inside
  // the loop below. `today → horizonEnd` is the widest window any lease can
  // ask for (each `rangeEnd` is capped at `horizonEnd`), so this is a
  // superset and each lease still reads only its own range out of it.
  const allocatedByVehicle = await listAllocatedDatesForVehicles(
    writer,
    activeLeases.map((l) => l.vehicleId),
    today,
    horizonEnd,
  );
  for (const l of activeLeases) {
    try {
      const rangeEnd = l.endDate !== null && l.endDate < horizonEnd ? l.endDate : horizonEnd;
      if (rangeEnd < today) continue;

      const existing = allocatedByVehicle.get(l.vehicleId) ?? EMPTY_DATES;
      const days: NewAllocationDay[] = [];
      for (let d = today; d <= rangeEnd; d = addDays(d, 1)) {
        if (existing.has(d)) continue;
        days.push({
          id: newId(),
          businessId: l.businessId,
          vehicleId: l.vehicleId,
          businessDate: d,
          arrangement: "A",
          sourceType: "lease",
          sourceId: l.id,
        });
      }
      if (days.length > 0) {
        await insertAllocationDaysIdempotent(writer, days);
        allocationsCreated += days.length;
      }
    } catch (err) {
      errors.push({
        sourceType: "lease",
        sourceId: l.id,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const activeDailyLeases = await listActiveDailyLeasesForCalendar(writer, today);
  for (const dl of activeDailyLeases) {
    try {
      const openPeriod = await openPeriodFor(dl.businessId);
      const result = await bringLeaseUpToDate(writer, dl, openPeriod, today, horizonDays);
      if (result === null) continue;
      allocationsCreated += result.allocationsCreated;
      dayRecordsCreated += result.dayRecordsCreated;
      pastDayRecordsCreated += result.pastDayRecordsCreated;
    } catch (err) {
      errors.push({
        sourceType: "daily_lease",
        sourceId: dl.id,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { allocationsCreated, dayRecordsCreated, pastDayRecordsCreated, errors };
}

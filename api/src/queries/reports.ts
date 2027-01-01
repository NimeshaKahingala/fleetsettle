import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm";
import type { Reader, Tx, Writer } from "../db/client.js";
import {
  accountingPeriod,
  adjustment,
  advance,
  appUser,
  bankingEvent,
  businessMember,
  customer,
  dayRecord,
  deposit,
  driver,
  expense,
  incident,
  insuranceClaim,
  obligation,
  odometerReading,
  ownershipShare,
  partnerPayout,
  payment,
  trip,
  vehicle,
  vehicleUnavailability,
  writeOff,
} from "../db/schema.js";
import { sumDepositMovementsBulk } from "./driver-money.js";
import { CLAIM_IS_LIVE } from "./incident.js";
import { RENTAL_NEVER_RAN } from "./lease.js";

type ReadDb = Reader | Writer | Tx;

/**
 * GAP-145: the one accumulate-into-a-pre-seeded-map step every bulk sum
 * below shares. Every map passed here was built as
 * `new Map(ids.map((id) => [id, 0n]))` before its own SQL rows are folded
 * in, so a missing key at this point is a real bug (an id that reached
 * here without being seeded), not a legitimate absence — W-56 governs a
 * vehicle with no matching rows, which is exactly what the pre-seeded 0n
 * already represents, correctly, before this function is ever called.
 */
function addToBigIntMap(map: Map<string, bigint>, key: string, amount: bigint): void {
  // eslint-disable-next-line no-restricted-syntax -- allow: see this function's own doc comment — every map reaching here is pre-seeded with 0n for every legal key
  map.set(key, (map.get(key) ?? 0n) + amount);
}

/** GAP-145: `new Map(ids.map((id) => [id, 0n]))`, named — every bulk-sum function below starts from this, so a missing id downstream is always a real bug, never a legitimate absence (`addToBigIntMap`'s own comment). */
function zeroSeededMap(ids: string[]): Map<string, bigint> {
  return new Map(ids.map((id) => [id, 0n]));
}

interface VehicleTotalRow {
  vehicleId: string | null;
  total: string;
}

/**
 * GAP-145: the one "fold a `GROUP BY vehicle_id` query's rows into a
 * pre-seeded map" step every single-dimension bulk sum shares —
 * `sumVehicleEarnedForPeriodBulk`/`CostsForPeriodBulk`/`EarnedForDateRangeBulk`/
 * `CostsForDateRangeBulk` each run this twice, once per source table. A
 * `NULL` `vehicleId` only happens on `obligation`'s own overhead rows,
 * already excluded by every caller's `inArray(vehicleId, vehicleIds)` —
 * checked here once rather than once per call site.
 */
/**
 * GAP-179/B26: the one place the SQL-side sums below are turned back into
 * `bigint`, and the reason they do not write `?? 0n` at the call site.
 *
 * Two different zeros meet here and only one of them is a fact. `COALESCE(
 * SUM(…), 0)` returning `"0"` is a real Rs 0 — this business genuinely had
 * no overheads that period — and must be reported as such. A *missing row*
 * is not that: a bare aggregate with no `GROUP BY` always returns exactly
 * one row, so its absence means the query itself is broken, and defaulting
 * that to zero would report a confident wrong number of precisely the kind
 * W-56 exists to prevent. So the first is returned and the second throws.
 */
function singleAggregateTotal(rows: { total: string }[]): bigint {
  const total = rows[0]?.total;
  if (total === undefined) {
    throw new Error("An aggregate query returned no row — the query is wrong, not the data");
  }
  return BigInt(total);
}

function foldIntoBigIntMap(map: Map<string, bigint>, rows: VehicleTotalRow[]): void {
  for (const r of rows) {
    if (r.vehicleId === null) continue;
    addToBigIntMap(map, r.vehicleId, BigInt(r.total));
  }
}

interface VehiclePeriodTotalRow {
  vehicleId: string | null;
  periodId: string | null;
  total: string;
}

/** `foldIntoBigIntMap`'s own shape, one level deeper — for `sumVehicleEarnedForPeriodsBulk`/`CostsForPeriodsBulk`, whose maps are keyed by period first. A row naming a period this map was never seeded for (should not happen — every caller seeds from the exact `periodIds` its own query filters on) is silently skipped rather than thrown, the same "trust the seed, don't invent a bucket for it" reasoning `addToBigIntMap` already carries. */
function foldIntoNestedBigIntMap(
  map: Map<string, Map<string, bigint>>,
  rows: VehiclePeriodTotalRow[],
): void {
  for (const r of rows) {
    if (r.vehicleId === null || r.periodId === null) continue;
    const byVehicle = map.get(r.periodId);
    if (!byVehicle) continue;
    addToBigIntMap(byVehicle, r.vehicleId, BigInt(r.total));
  }
}

/**
 * M-1/D1, 31 Aug 2026: `sumVehicleEarned*`/`sumVehicleCosts*` and the UC-99
 * export (`listTransactionsForDateRange`) each independently listed which
 * obligation kinds count — and had drifted: the export already included
 * `customer_contribution`, `insurance_settlement` and `write_off`, none of
 * which the report side read at all, and neither side subtracted
 * `waived_minor` from what a receivable actually collects. One shared list
 * per direction, read by every sum function below and by
 * `listObligationTransactionsForDateRange`, so the two families cannot
 * drift again the same way.
 */
export const EARNED_OBLIGATION_KINDS = [
  "rent",
  "daily_amount",
  "mileage_excess",
  // GAP-175: the customer half of an incident recovery — a receivable like
  // any other, raised by `recordCustomerContribution` against `obligation`.
  "customer_contribution",
] as const;
export const COST_OBLIGATION_KINDS = ["driver_fee", "management_fee"] as const;

/**
 * M-1/D1: the insurer half of an incident recovery, recognised when the
 * money actually arrives — the same basis
 * `listInsuranceSettlementTransactionsForDateRange`'s own comment already
 * justifies (a claim is money *expected* until it lands). `insurance_claim`
 * carries no `vehicle_id` of its own; the incident it belongs to does.
 *
 * GAP-393: a claim whose recovery was voided is left out (`CLAIM_IS_LIVE`),
 * here and in every read of a settlement below.
 */
async function sumInsuranceSettlementForPeriodBulk(
  db: ReadDb,
  vehicleIds: string[],
  periodId: string,
): Promise<VehicleTotalRow[]> {
  if (vehicleIds.length === 0) return [];
  return db
    .select({
      vehicleId: incident.vehicleId,
      total: sql<string>`SUM(${insuranceClaim.receivedAmountMinor})`,
    })
    .from(insuranceClaim)
    .innerJoin(incident, eq(incident.id, insuranceClaim.incidentId))
    .where(
      and(
        inArray(incident.vehicleId, vehicleIds),
        eq(insuranceClaim.receivedPeriodId, periodId),
        sql`${insuranceClaim.receivedAmountMinor} > 0`,
        CLAIM_IS_LIVE,
      ),
    )
    .groupBy(incident.vehicleId);
}

/** `sumInsuranceSettlementForPeriodBulk`'s own query, keyed by `received_on` falling in `[from, to]` rather than `received_period_id` — for the date-range report family, the same `postedPeriodId`-vs-`dueOn` split every other earned/cost pair in this file already has. */
async function sumInsuranceSettlementForDateRangeBulk(
  db: ReadDb,
  vehicleIds: string[],
  from: string,
  to: string,
): Promise<VehicleTotalRow[]> {
  if (vehicleIds.length === 0) return [];
  return db
    .select({
      vehicleId: incident.vehicleId,
      total: sql<string>`SUM(${insuranceClaim.receivedAmountMinor})`,
    })
    .from(insuranceClaim)
    .innerJoin(incident, eq(incident.id, insuranceClaim.incidentId))
    .where(
      and(
        inArray(incident.vehicleId, vehicleIds),
        gte(insuranceClaim.receivedOn, from),
        lte(insuranceClaim.receivedOn, to),
        sql`${insuranceClaim.receivedAmountMinor} > 0`,
        CLAIM_IS_LIVE,
      ),
    )
    .groupBy(incident.vehicleId);
}

/**
 * M-1/D1: a write-off is a loss you were handed, never netted against the
 * obligation that earned it (W-28/INV-14, same as `listWriteOffTransactionsForDateRange`'s
 * own comment) — booked as its own cost, in the period it was written off,
 * not retroactively into the month the original charge was raised.
 */
async function sumWriteOffForPeriodBulk(
  db: ReadDb,
  vehicleIds: string[],
  periodId: string,
): Promise<VehicleTotalRow[]> {
  if (vehicleIds.length === 0) return [];
  return db
    .select({ vehicleId: writeOff.vehicleId, total: sql<string>`SUM(${writeOff.amountMinor})` })
    .from(writeOff)
    .where(
      and(
        inArray(writeOff.vehicleId, vehicleIds),
        eq(writeOff.postedPeriodId, periodId),
        isNull(writeOff.voidedAt),
      ),
    )
    .groupBy(writeOff.vehicleId);
}

/** `sumWriteOffForPeriodBulk`'s own query, keyed by `written_off_on` falling in `[from, to]` rather than `posted_period_id`. */
async function sumWriteOffForDateRangeBulk(
  db: ReadDb,
  vehicleIds: string[],
  from: string,
  to: string,
): Promise<VehicleTotalRow[]> {
  if (vehicleIds.length === 0) return [];
  return db
    .select({ vehicleId: writeOff.vehicleId, total: sql<string>`SUM(${writeOff.amountMinor})` })
    .from(writeOff)
    .where(
      and(
        inArray(writeOff.vehicleId, vehicleIds),
        gte(writeOff.writtenOffOn, from),
        lte(writeOff.writtenOffOn, to),
        isNull(writeOff.voidedAt),
      ),
    )
    .groupBy(writeOff.vehicleId);
}

/** `sumInsuranceSettlementForPeriodBulk`'s own query, additionally grouped by `received_period_id` — for `sumVehicleEarnedForPeriodsBulk` (partner.ts's all-time balance), the same "every period in one round trip" shape `foldIntoNestedBigIntMap` already folds. */
async function sumInsuranceSettlementForPeriodsBulk(
  db: ReadDb,
  vehicleIds: string[],
  periodIds: string[],
): Promise<VehiclePeriodTotalRow[]> {
  if (vehicleIds.length === 0 || periodIds.length === 0) return [];
  return db
    .select({
      vehicleId: incident.vehicleId,
      periodId: insuranceClaim.receivedPeriodId,
      total: sql<string>`SUM(${insuranceClaim.receivedAmountMinor})`,
    })
    .from(insuranceClaim)
    .innerJoin(incident, eq(incident.id, insuranceClaim.incidentId))
    .where(
      and(
        inArray(incident.vehicleId, vehicleIds),
        inArray(insuranceClaim.receivedPeriodId, periodIds),
        sql`${insuranceClaim.receivedAmountMinor} > 0`,
        CLAIM_IS_LIVE,
      ),
    )
    .groupBy(incident.vehicleId, insuranceClaim.receivedPeriodId);
}

/** `sumWriteOffForPeriodBulk`'s own query, additionally grouped by `posted_period_id` — `sumVehicleCostsForPeriodsBulk`'s own sibling, same reasoning as `sumInsuranceSettlementForPeriodsBulk` above. */
async function sumWriteOffForPeriodsBulk(
  db: ReadDb,
  vehicleIds: string[],
  periodIds: string[],
): Promise<VehiclePeriodTotalRow[]> {
  if (vehicleIds.length === 0 || periodIds.length === 0) return [];
  return db
    .select({
      vehicleId: writeOff.vehicleId,
      periodId: writeOff.postedPeriodId,
      total: sql<string>`SUM(${writeOff.amountMinor})`,
    })
    .from(writeOff)
    .where(
      and(
        inArray(writeOff.vehicleId, vehicleIds),
        inArray(writeOff.postedPeriodId, periodIds),
        isNull(writeOff.voidedAt),
      ),
    )
    .groupBy(writeOff.vehicleId, writeOff.postedPeriodId);
}

/**
 * UC-70/DM §15: "everything recognised in the accounting period" (W-40) —
 * rent, the daily amount, and mileage excess all live on `obligation`; trip
 * income is recognised at closing (W-41), never on `obligation`.
 *
 * **Has no call site, and neither do `sumVehicleCostsForPeriod` and
 * `sumVehicleCostsForDateRange` — checked, not assumed, 24 Aug 2026.**
 * GAP-145 replaced all three with their `…Bulk` variants and left these
 * behind. GAP-179/B26 lists their JS `reduce` alongside the three live ones
 * fixed this pass; converting code that never runs buys nothing, so they
 * were deliberately left as they are rather than "optimised" for the sake of
 * uniformity. **Not deleted either**, and that is the more interesting half:
 * each `…Bulk` function's own doc comment explains itself by reference to
 * these ("`sumVehicleEarnedForPeriod`'s own two queries, grouped across…"),
 * so deleting them would orphan the explanation of the code that replaced
 * them. If they are ever removed, those comments move first.
 */
export async function sumVehicleEarnedForPeriod(
  db: ReadDb,
  vehicleId: string,
  periodId: string,
): Promise<bigint> {
  const obligationRows = await db
    .select({ amountMinor: obligation.amountMinor })
    .from(obligation)
    .where(
      and(
        eq(obligation.vehicleId, vehicleId),
        eq(obligation.postedPeriodId, periodId),
        eq(obligation.direction, "owed_to_us"),
        sql`${obligation.kind} IN ('rent', 'daily_amount', 'mileage_excess')`,
        isNull(obligation.voidedAt),
      ),
    );
  const tripRows = await db
    .select({ amountMinor: trip.agreedAmountMinor })
    .from(trip)
    .where(
      and(
        eq(trip.vehicleId, vehicleId),
        eq(trip.postedPeriodId, periodId),
        eq(trip.status, "closed"),
      ),
    );
  return (
    obligationRows.reduce((sum, r) => sum + r.amountMinor, 0n) +
    tripRows.reduce((sum, r) => sum + r.amountMinor, 0n)
  );
}

/**
 * GAP-145: `sumVehicleEarnedForPeriod`'s own two queries, grouped across
 * every vehicle in `vehicleIds` instead of run once per vehicle —
 * `getVehicleMonthReport`'s own per-vehicle loop was the direct cause of a
 * live 500 (`GET /api/partner/{userId}`), which recomputes this report once
 * per accounting period: at 79 subrequests for one six-vehicle business
 * against a Workers Free ceiling of 50. Two queries total, not `2 ×
 * vehicles`. Every id in `vehicleIds` gets an entry in the returned map,
 * `0n` when nothing was found — the caller's own `?? 0n` fallback moves
 * here so nothing downstream has to know the difference between "zero" and
 * "absent" (W-56 is still honoured: a vehicle with no rows genuinely earned
 * nothing in this period, not a missing figure).
 *
 * **M-1/D1, 31 Aug 2026: net, not gross.** `SUM(amount_minor - waived_minor)`
 * — a waiver is a discount decision on what was ever really charged (FL
 * §5.73: "the month shows the 340 charged and the 340 waived"), not income
 * this report should count and then silently never collect. Gains a third
 * and fourth source: `customer_contribution` folded into
 * `EARNED_OBLIGATION_KINDS` above, and the insurer settlement
 * (`sumInsuranceSettlementForPeriodBulk`) — both already counted in UC-99's
 * export, neither counted here before this fix, which is the whole reason
 * the two could never reconcile.
 */
export async function sumVehicleEarnedForPeriodBulk(
  db: ReadDb,
  vehicleIds: string[],
  periodId: string,
): Promise<Map<string, bigint>> {
  const out = zeroSeededMap(vehicleIds);
  if (vehicleIds.length === 0) return out;

  const [obligationRows, tripRows, insuranceRows] = await Promise.all([
    db
      .select({
        vehicleId: obligation.vehicleId,
        total: sql<string>`SUM(${obligation.amountMinor} - ${obligation.waivedMinor})`,
      })
      .from(obligation)
      .where(
        and(
          inArray(obligation.vehicleId, vehicleIds),
          eq(obligation.postedPeriodId, periodId),
          eq(obligation.direction, "owed_to_us"),
          inArray(obligation.kind, EARNED_OBLIGATION_KINDS),
          isNull(obligation.voidedAt),
        ),
      )
      .groupBy(obligation.vehicleId),
    db
      .select({ vehicleId: trip.vehicleId, total: sql<string>`SUM(${trip.agreedAmountMinor})` })
      .from(trip)
      .where(
        and(
          inArray(trip.vehicleId, vehicleIds),
          eq(trip.postedPeriodId, periodId),
          eq(trip.status, "closed"),
        ),
      )
      .groupBy(trip.vehicleId),
    sumInsuranceSettlementForPeriodBulk(db, vehicleIds, periodId),
  ]);

  foldIntoBigIntMap(out, obligationRows);
  foldIntoBigIntMap(out, tripRows);
  foldIntoBigIntMap(out, insuranceRows);
  return out;
}

/**
 * GAP-145: `sumVehicleEarnedForPeriodBulk`'s own two queries, additionally
 * grouped by `postedPeriodId` — every vehicle across every period in
 * `periodIds` in one round trip each, rather than one call per period.
 * Built for `sumAllTimeEarnedForUser` (partner.ts), which used to call the
 * single-period, single-vehicle version once per accounting period —
 * `O(vehicles × periods)` round trips on the same endpoint GAP-145 already
 * found fanning out past Workers Free's subrequest ceiling.
 *
 * **M-1/D1, 31 Aug 2026: net, not gross** — `sumVehicleEarnedForPeriodBulk`'s
 * own fix, applied here too. This feeds `sumAllTimeEarnedForUser`'s own
 * per-vehicle profit split (partner.ts) — leaving this variant on the old
 * gross basis while its single-period sibling moved to net would have
 * reintroduced the exact disagreement M-1 exists to close, one level
 * removed (a partner's own all-time balance against the vehicle P&L it is
 * derived from).
 */
export async function sumVehicleEarnedForPeriodsBulk(
  db: ReadDb,
  vehicleIds: string[],
  periodIds: string[],
): Promise<Map<string, Map<string, bigint>>> {
  const out = new Map(periodIds.map((pid) => [pid, zeroSeededMap(vehicleIds)]));
  if (vehicleIds.length === 0 || periodIds.length === 0) return out;

  const [obligationRows, tripRows, insuranceRows] = await Promise.all([
    db
      .select({
        vehicleId: obligation.vehicleId,
        periodId: obligation.postedPeriodId,
        total: sql<string>`SUM(${obligation.amountMinor} - ${obligation.waivedMinor})`,
      })
      .from(obligation)
      .where(
        and(
          inArray(obligation.vehicleId, vehicleIds),
          inArray(obligation.postedPeriodId, periodIds),
          eq(obligation.direction, "owed_to_us"),
          inArray(obligation.kind, EARNED_OBLIGATION_KINDS),
          isNull(obligation.voidedAt),
        ),
      )
      .groupBy(obligation.vehicleId, obligation.postedPeriodId),
    db
      .select({
        vehicleId: trip.vehicleId,
        periodId: trip.postedPeriodId,
        total: sql<string>`SUM(${trip.agreedAmountMinor})`,
      })
      .from(trip)
      .where(
        and(
          inArray(trip.vehicleId, vehicleIds),
          inArray(trip.postedPeriodId, periodIds),
          eq(trip.status, "closed"),
        ),
      )
      .groupBy(trip.vehicleId, trip.postedPeriodId),
    sumInsuranceSettlementForPeriodsBulk(db, vehicleIds, periodIds),
  ]);

  foldIntoNestedBigIntMap(out, obligationRows);
  foldIntoNestedBigIntMap(out, tripRows);
  foldIntoNestedBigIntMap(out, insuranceRows);
  return out;
}

/**
 * `sumVehicleCostsForPeriodBulk`'s own two queries, additionally grouped by
 * `postedPeriodId` — see `sumVehicleEarnedForPeriodsBulk`'s comment for why.
 *
 * **M-1/D1, 31 Aug 2026: gains `write_off`** — the same reasoning as
 * `sumVehicleCostsForPeriodBulk`'s own fix.
 */
export async function sumVehicleCostsForPeriodsBulk(
  db: ReadDb,
  vehicleIds: string[],
  periodIds: string[],
): Promise<Map<string, Map<string, bigint>>> {
  const out = new Map(periodIds.map((pid) => [pid, zeroSeededMap(vehicleIds)]));
  if (vehicleIds.length === 0 || periodIds.length === 0) return out;

  const [expenseRows, obligationRows, writeOffRows] = await Promise.all([
    db
      .select({
        vehicleId: expense.vehicleId,
        periodId: expense.postedPeriodId,
        total: sql<string>`SUM(${expense.amountMinor})`,
      })
      .from(expense)
      .where(
        and(
          inArray(expense.vehicleId, vehicleIds),
          inArray(expense.postedPeriodId, periodIds),
          eq(expense.borneBy, "us"),
          isNull(expense.voidedAt),
        ),
      )
      .groupBy(expense.vehicleId, expense.postedPeriodId),
    db
      .select({
        vehicleId: obligation.vehicleId,
        periodId: obligation.postedPeriodId,
        total: sql<string>`SUM(${obligation.amountMinor})`,
      })
      .from(obligation)
      .where(
        and(
          inArray(obligation.vehicleId, vehicleIds),
          inArray(obligation.postedPeriodId, periodIds),
          eq(obligation.direction, "owed_by_us"),
          inArray(obligation.kind, COST_OBLIGATION_KINDS),
          isNull(obligation.voidedAt),
        ),
      )
      .groupBy(obligation.vehicleId, obligation.postedPeriodId),
    sumWriteOffForPeriodsBulk(db, vehicleIds, periodIds),
  ]);

  foldIntoNestedBigIntMap(out, expenseRows);
  foldIntoNestedBigIntMap(out, obligationRows);
  foldIntoNestedBigIntMap(out, writeOffRows);
  return out;
}

/**
 * UC-79/GAP-19: `sumVehicleEarnedForPeriod`'s own logic, keyed by an
 * arbitrary date window instead of an accounting period — the utilisation
 * report's own `from`/`to` rarely lines up with one. Same fact, same
 * columns, same "never spread across days it wasn't actually posted for"
 * reading `postedPeriodId` already carries (W-25: rent is a fixed amount
 * per billing period, never prorated per day) — a monthly `rent` obligation
 * counts on its own `due_on`, exactly as it already does when it happens to
 * land in one accounting period rather than another. `obligation.dueOn` for
 * the window, `trip.closingDate` for the window (UC-70's own "trips by
 * closing date", INV-30).
 *
 * **M-1/D1, 31 Aug 2026: net, not gross**, plus `customer_contribution` and
 * the insurer settlement — `sumVehicleEarnedForPeriodBulk`'s own fix,
 * applied here too (`getUtilisationReport`'s revenue-per-available-day is
 * the same "earned" fact, on a date-range basis instead of a period one).
 */
export async function sumVehicleEarnedForDateRange(
  db: ReadDb,
  vehicleId: string,
  from: string,
  to: string,
): Promise<bigint> {
  // GAP-179/B26: summed in Postgres, not fetched and reduced in the Worker
  // (TS §7's bounded-CPU rule). `COALESCE(…, 0)` is load-bearing — `SUM()`
  // over zero rows is NULL, and the JS `reduce` this replaces returned `0n`
  // for a vehicle with no activity, which is a fact this report renders.
  const [obligationRows, tripRows, insuranceRows] = await Promise.all([
    db
      .select({
        total: sql<string>`COALESCE(SUM(${obligation.amountMinor} - ${obligation.waivedMinor}), 0)`,
      })
      .from(obligation)
      .where(
        and(
          eq(obligation.vehicleId, vehicleId),
          gte(obligation.dueOn, from),
          lte(obligation.dueOn, to),
          eq(obligation.direction, "owed_to_us"),
          inArray(obligation.kind, EARNED_OBLIGATION_KINDS),
          isNull(obligation.voidedAt),
        ),
      ),
    db
      .select({ total: sql<string>`COALESCE(SUM(${trip.agreedAmountMinor}), 0)` })
      .from(trip)
      .where(
        and(
          eq(trip.vehicleId, vehicleId),
          gte(trip.closingDate, from),
          lte(trip.closingDate, to),
          eq(trip.status, "closed"),
        ),
      ),
    db
      .select({
        total: sql<string>`COALESCE(SUM(${insuranceClaim.receivedAmountMinor}), 0)`,
      })
      .from(insuranceClaim)
      .innerJoin(incident, eq(incident.id, insuranceClaim.incidentId))
      .where(
        and(
          eq(incident.vehicleId, vehicleId),
          gte(insuranceClaim.receivedOn, from),
          lte(insuranceClaim.receivedOn, to),
          sql`${insuranceClaim.receivedAmountMinor} > 0`,
          CLAIM_IS_LIVE,
        ),
      ),
  ]);
  return (
    singleAggregateTotal(obligationRows) +
    singleAggregateTotal(tripRows) +
    singleAggregateTotal(insuranceRows)
  );
}

/**
 * GAP-145: `sumVehicleEarnedForDateRange`'s own two queries, grouped across
 * every vehicle in `vehicleIds` — `getVehicleYearReport`'s own per-vehicle
 * loop, see `sumVehicleEarnedForPeriodBulk`'s comment for why this exists.
 *
 * **M-1/D1, 31 Aug 2026: net, not gross**, plus `customer_contribution` and
 * the insurer settlement — `sumVehicleEarnedForPeriodBulk`'s own fix,
 * applied here too.
 */
export async function sumVehicleEarnedForDateRangeBulk(
  db: ReadDb,
  vehicleIds: string[],
  from: string,
  to: string,
): Promise<Map<string, bigint>> {
  const out = zeroSeededMap(vehicleIds);
  if (vehicleIds.length === 0) return out;

  const [obligationRows, tripRows, insuranceRows] = await Promise.all([
    db
      .select({
        vehicleId: obligation.vehicleId,
        total: sql<string>`SUM(${obligation.amountMinor} - ${obligation.waivedMinor})`,
      })
      .from(obligation)
      .where(
        and(
          inArray(obligation.vehicleId, vehicleIds),
          gte(obligation.dueOn, from),
          lte(obligation.dueOn, to),
          eq(obligation.direction, "owed_to_us"),
          inArray(obligation.kind, EARNED_OBLIGATION_KINDS),
          isNull(obligation.voidedAt),
        ),
      )
      .groupBy(obligation.vehicleId),
    db
      .select({ vehicleId: trip.vehicleId, total: sql<string>`SUM(${trip.agreedAmountMinor})` })
      .from(trip)
      .where(
        and(
          inArray(trip.vehicleId, vehicleIds),
          gte(trip.closingDate, from),
          lte(trip.closingDate, to),
          eq(trip.status, "closed"),
        ),
      )
      .groupBy(trip.vehicleId),
    sumInsuranceSettlementForDateRangeBulk(db, vehicleIds, from, to),
  ]);

  foldIntoBigIntMap(out, obligationRows);
  foldIntoBigIntMap(out, tripRows);
  foldIntoBigIntMap(out, insuranceRows);
  return out;
}

/**
 * GAP-18/UC-73: `sumVehicleCostsForPeriod`'s own logic, keyed by an
 * arbitrary date window the way `sumVehicleEarnedForDateRange` already is
 * for the earned side — `expense.spentOn` and `obligation.dueOn` in place of
 * `postedPeriodId`, same kind/direction/borne-by filters, same reasoning.
 */
export async function sumVehicleCostsForDateRange(
  db: ReadDb,
  vehicleId: string,
  from: string,
  to: string,
): Promise<bigint> {
  const expenseRows = await db
    .select({ amountMinor: expense.amountMinor })
    .from(expense)
    .where(
      and(
        eq(expense.vehicleId, vehicleId),
        gte(expense.spentOn, from),
        lte(expense.spentOn, to),
        eq(expense.borneBy, "us"),
        isNull(expense.voidedAt),
      ),
    );
  const obligationRows = await db
    .select({ amountMinor: obligation.amountMinor })
    .from(obligation)
    .where(
      and(
        eq(obligation.vehicleId, vehicleId),
        gte(obligation.dueOn, from),
        lte(obligation.dueOn, to),
        eq(obligation.direction, "owed_by_us"),
        sql`${obligation.kind} IN ('driver_fee', 'management_fee')`,
        isNull(obligation.voidedAt),
      ),
    );
  return (
    expenseRows.reduce((sum, r) => sum + r.amountMinor, 0n) +
    obligationRows.reduce((sum, r) => sum + r.amountMinor, 0n)
  );
}

/**
 * GAP-145: `sumVehicleCostsForDateRange`'s own two queries, grouped across
 * every vehicle in `vehicleIds` — see `sumVehicleEarnedForPeriodBulk`'s
 * comment for why this exists.
 *
 * **M-1/D1, 31 Aug 2026: gains `write_off`** — the same reasoning as
 * `sumVehicleCostsForPeriodBulk`'s own fix.
 */
export async function sumVehicleCostsForDateRangeBulk(
  db: ReadDb,
  vehicleIds: string[],
  from: string,
  to: string,
): Promise<Map<string, bigint>> {
  const out = zeroSeededMap(vehicleIds);
  if (vehicleIds.length === 0) return out;

  const [expenseRows, obligationRows, writeOffRows] = await Promise.all([
    db
      .select({ vehicleId: expense.vehicleId, total: sql<string>`SUM(${expense.amountMinor})` })
      .from(expense)
      .where(
        and(
          inArray(expense.vehicleId, vehicleIds),
          gte(expense.spentOn, from),
          lte(expense.spentOn, to),
          eq(expense.borneBy, "us"),
          isNull(expense.voidedAt),
        ),
      )
      .groupBy(expense.vehicleId),
    db
      .select({
        vehicleId: obligation.vehicleId,
        total: sql<string>`SUM(${obligation.amountMinor})`,
      })
      .from(obligation)
      .where(
        and(
          inArray(obligation.vehicleId, vehicleIds),
          gte(obligation.dueOn, from),
          lte(obligation.dueOn, to),
          eq(obligation.direction, "owed_by_us"),
          inArray(obligation.kind, COST_OBLIGATION_KINDS),
          isNull(obligation.voidedAt),
        ),
      )
      .groupBy(obligation.vehicleId),
    sumWriteOffForDateRangeBulk(db, vehicleIds, from, to),
  ]);

  foldIntoBigIntMap(out, expenseRows);
  foldIntoBigIntMap(out, obligationRows);
  foldIntoBigIntMap(out, writeOffRows);
  return out;
}

/** UC-70/DM §15, reproduced verbatim: a cost query reading only `expense` under-reports every month with a trip by exactly its driver fee (W-53 covers the management fee the same way). Verified against G-1: 37,000 + 9,000 = 46,000. */
export async function sumVehicleCostsForPeriod(
  db: ReadDb,
  vehicleId: string,
  periodId: string,
): Promise<bigint> {
  const expenseRows = await db
    .select({ amountMinor: expense.amountMinor })
    .from(expense)
    .where(
      and(
        eq(expense.vehicleId, vehicleId),
        eq(expense.postedPeriodId, periodId),
        eq(expense.borneBy, "us"),
        isNull(expense.voidedAt),
      ),
    );
  const obligationRows = await db
    .select({ amountMinor: obligation.amountMinor })
    .from(obligation)
    .where(
      and(
        eq(obligation.vehicleId, vehicleId),
        eq(obligation.postedPeriodId, periodId),
        eq(obligation.direction, "owed_by_us"),
        sql`${obligation.kind} IN ('driver_fee', 'management_fee')`,
        isNull(obligation.voidedAt),
      ),
    );
  return (
    expenseRows.reduce((sum, r) => sum + r.amountMinor, 0n) +
    obligationRows.reduce((sum, r) => sum + r.amountMinor, 0n)
  );
}

/**
 * GAP-145: `sumVehicleCostsForPeriod`'s own two queries, grouped across
 * every vehicle in `vehicleIds` instead of run once per vehicle — see
 * `sumVehicleEarnedForPeriodBulk`'s own comment for why.
 *
 * **M-1/D1, 31 Aug 2026: gains `write_off`.** A write-off is a loss you were
 * handed (W-28), never netted against the obligation that earned it —
 * booked as its own cost, in the period it was written off, via
 * `sumWriteOffForPeriodBulk`. Also fixes UC-70's own asymmetry: `write_off`
 * was already in UC-99's export as an "out" transaction, but never reached
 * this sum, so a written-off receivable looked collected here and
 * abandoned there.
 */
export async function sumVehicleCostsForPeriodBulk(
  db: ReadDb,
  vehicleIds: string[],
  periodId: string,
): Promise<Map<string, bigint>> {
  const out = zeroSeededMap(vehicleIds);
  if (vehicleIds.length === 0) return out;

  const [expenseRows, obligationRows, writeOffRows] = await Promise.all([
    db
      .select({ vehicleId: expense.vehicleId, total: sql<string>`SUM(${expense.amountMinor})` })
      .from(expense)
      .where(
        and(
          inArray(expense.vehicleId, vehicleIds),
          eq(expense.postedPeriodId, periodId),
          eq(expense.borneBy, "us"),
          isNull(expense.voidedAt),
        ),
      )
      .groupBy(expense.vehicleId),
    db
      .select({
        vehicleId: obligation.vehicleId,
        total: sql<string>`SUM(${obligation.amountMinor})`,
      })
      .from(obligation)
      .where(
        and(
          inArray(obligation.vehicleId, vehicleIds),
          eq(obligation.postedPeriodId, periodId),
          eq(obligation.direction, "owed_by_us"),
          inArray(obligation.kind, COST_OBLIGATION_KINDS),
          isNull(obligation.voidedAt),
        ),
      )
      .groupBy(obligation.vehicleId),
    sumWriteOffForPeriodBulk(db, vehicleIds, periodId),
  ]);

  foldIntoBigIntMap(out, expenseRows);
  foldIntoBigIntMap(out, obligationRows);
  foldIntoBigIntMap(out, writeOffRows);
  return out;
}

/**
 * GAP-188/DM §15: one late line — an input `sumVehicleEarnedForPeriodBulk`/
 * `sumVehicleCostsForPeriodBulk` already counted, listed here rather than
 * re-summed. `kind` is an obligation kind, `expense.category`, `"trip"` or
 * `"write_off"`, in `labelForTransactionKind`'s own vocabulary.
 *
 * `amountMinor` is signed: what the row did to the total `sign` names. Only a
 * `"waiver"` line is negative; it carries the id and kind of the charge it
 * reduces, so `id` alone does not identify a line.
 */
export interface LateFactRow {
  vehicleId: string;
  id: string;
  line: "entry" | "waiver";
  kind: string;
  amountMinor: bigint;
  sign: "earned" | "cost";
  belongsToPeriodStart: string;
}

/**
 * GAP-188/GAP-250/DM §15: every row the two sums above read that carries a
 * `belongs_to_period_id`, unsummed. **The invariant: a vehicle's lines, added
 * up per `sign`, are exactly the late part of its earned and cost totals** —
 * so a kind or a source added to either sum is added here too.
 * `reports.test.ts` walks the same two kind lists and fails on a missed kind;
 * a new source (another table) needs its own late row in that fixture.
 *
 * A waived charge is two lines, the full charge and the waiver against it
 * (F-2.4: "the 340 charged and the 340 waived"). The waiver is read from
 * `obligation.waived_minor`, not from `adjustment`, because that is what the
 * sum subtracts, today in the charge's own period: a waiver is listed here
 * when its charge is, whatever date it was given on. One given after that
 * period closed changes the closed month's figure (GAP-259).
 *
 * The insurer settlement is not listed. It is counted by `received_period_id`
 * and `insurance_claim` has no late flag; one recorded after its month closed
 * changes that closed month's figure instead of posting here (GAP-259).
 *
 * `belongsToPeriodId` is guaranteed non-null by the predicate, so the join to
 * `accountingPeriod` is inner: a dangling FK would be a real data-integrity
 * bug, not a legitimate absence to tolerate.
 */
export async function listLateFactLinesForVehiclesBulk(
  db: ReadDb,
  vehicleIds: string[],
  periodId: string,
): Promise<Map<string, LateFactRow[]>> {
  const out = new Map<string, LateFactRow[]>(vehicleIds.map((id) => [id, []]));
  if (vehicleIds.length === 0) return out;

  const push = (row: LateFactRow) => out.get(row.vehicleId)?.push(row);

  const [earnedObligationRows, earnedTripRows, costExpenseRows, costObligationRows, writeOffRows] =
    await Promise.all([
      db
        .select({
          vehicleId: obligation.vehicleId,
          id: obligation.id,
          kind: obligation.kind,
          amountMinor: obligation.amountMinor,
          waivedMinor: obligation.waivedMinor,
          belongsToPeriodStart: accountingPeriod.periodStart,
        })
        .from(obligation)
        .innerJoin(accountingPeriod, eq(accountingPeriod.id, obligation.belongsToPeriodId))
        .where(
          and(
            inArray(obligation.vehicleId, vehicleIds),
            eq(obligation.postedPeriodId, periodId),
            eq(obligation.direction, "owed_to_us"),
            inArray(obligation.kind, EARNED_OBLIGATION_KINDS),
            isNull(obligation.voidedAt),
            isNotNull(obligation.belongsToPeriodId),
          ),
        ),
      db
        .select({
          vehicleId: trip.vehicleId,
          id: trip.id,
          amountMinor: trip.agreedAmountMinor,
          belongsToPeriodStart: accountingPeriod.periodStart,
        })
        .from(trip)
        .innerJoin(accountingPeriod, eq(accountingPeriod.id, trip.belongsToPeriodId))
        .where(
          and(
            inArray(trip.vehicleId, vehicleIds),
            eq(trip.postedPeriodId, periodId),
            eq(trip.status, "closed"),
            isNotNull(trip.belongsToPeriodId),
          ),
        ),
      db
        .select({
          vehicleId: expense.vehicleId,
          id: expense.id,
          kind: expense.category,
          amountMinor: expense.amountMinor,
          belongsToPeriodStart: accountingPeriod.periodStart,
        })
        .from(expense)
        .innerJoin(accountingPeriod, eq(accountingPeriod.id, expense.belongsToPeriodId))
        .where(
          and(
            inArray(expense.vehicleId, vehicleIds),
            eq(expense.postedPeriodId, periodId),
            eq(expense.borneBy, "us"),
            isNull(expense.voidedAt),
            isNotNull(expense.belongsToPeriodId),
          ),
        ),
      db
        .select({
          vehicleId: obligation.vehicleId,
          id: obligation.id,
          kind: obligation.kind,
          amountMinor: obligation.amountMinor,
          belongsToPeriodStart: accountingPeriod.periodStart,
        })
        .from(obligation)
        .innerJoin(accountingPeriod, eq(accountingPeriod.id, obligation.belongsToPeriodId))
        .where(
          and(
            inArray(obligation.vehicleId, vehicleIds),
            eq(obligation.postedPeriodId, periodId),
            eq(obligation.direction, "owed_by_us"),
            inArray(obligation.kind, COST_OBLIGATION_KINDS),
            isNull(obligation.voidedAt),
            isNotNull(obligation.belongsToPeriodId),
          ),
        ),
      db
        .select({
          vehicleId: writeOff.vehicleId,
          id: writeOff.id,
          amountMinor: writeOff.amountMinor,
          belongsToPeriodStart: accountingPeriod.periodStart,
        })
        .from(writeOff)
        .innerJoin(accountingPeriod, eq(accountingPeriod.id, writeOff.belongsToPeriodId))
        .where(
          and(
            inArray(writeOff.vehicleId, vehicleIds),
            eq(writeOff.postedPeriodId, periodId),
            isNull(writeOff.voidedAt),
            isNotNull(writeOff.belongsToPeriodId),
          ),
        ),
    ]);

  for (const { waivedMinor, ...r } of earnedObligationRows) {
    if (r.vehicleId === null) continue;
    const charge = { ...r, vehicleId: r.vehicleId, sign: "earned" as const };
    push({ ...charge, line: "entry" });
    if (waivedMinor > 0n) push({ ...charge, line: "waiver", amountMinor: -waivedMinor });
  }
  for (const r of earnedTripRows) {
    push({ ...r, line: "entry", kind: "trip", sign: "earned" });
  }
  for (const r of [...costExpenseRows, ...costObligationRows]) {
    if (r.vehicleId === null) continue;
    push({ ...r, line: "entry", vehicleId: r.vehicleId, sign: "cost" });
  }
  for (const r of writeOffRows) {
    if (r.vehicleId === null) continue;
    push({ ...r, line: "entry", kind: "write_off", vehicleId: r.vehicleId, sign: "cost" });
  }

  return out;
}

/**
 * GAP-41/UC-66/W-32: the same filter set as `sumVehicleCostsForPeriod`'s
 * `expense` half, with `vehicle_id IS NULL` in place of a specific
 * vehicle. No `obligation` half — `driver_fee` and `management_fee` are
 * always raised against a vehicle's own arrangement, so an overhead
 * obligation cannot exist to double-count.
 */
export async function sumOverheadsForPeriod(
  db: ReadDb,
  businessId: string,
  periodId: string,
): Promise<bigint> {
  // GAP-179/B26: see `sumVehicleEarnedForDateRange` on why `COALESCE(…, 0)`
  // is not decoration — a business with no overheads this period is a real
  // Rs 0, and `SUM()` over zero rows would hand back NULL.
  const rows = await db
    .select({ total: sql<string>`COALESCE(SUM(${expense.amountMinor}), 0)` })
    .from(expense)
    .where(
      and(
        eq(expense.businessId, businessId),
        isNull(expense.vehicleId),
        eq(expense.postedPeriodId, periodId),
        eq(expense.borneBy, "us"),
        isNull(expense.voidedAt),
      ),
    );
  return singleAggregateTotal(rows);
}

/** GAP-18/UC-73: `sumOverheadsForPeriod`'s own filter set, keyed by a date window (`expense.spent_on`) instead of `postedPeriodId` — a year has no single accounting period to key an overheads figure to. */
export async function sumOverheadsForDateRange(
  db: ReadDb,
  businessId: string,
  from: string,
  to: string,
): Promise<bigint> {
  // GAP-179/B26, same `COALESCE` reasoning as `sumOverheadsForPeriod` above.
  const rows = await db
    .select({ total: sql<string>`COALESCE(SUM(${expense.amountMinor}), 0)` })
    .from(expense)
    .where(
      and(
        eq(expense.businessId, businessId),
        isNull(expense.vehicleId),
        gte(expense.spentOn, from),
        lte(expense.spentOn, to),
        eq(expense.borneBy, "us"),
        isNull(expense.voidedAt),
      ),
    );
  return singleAggregateTotal(rows);
}

export interface OwnershipShareRow {
  userId: string;
  shareBp: number;
}

/**
 * GAP-145: batched across every vehicle in `vehicleIds` rather than one
 * query per vehicle — this replaced a per-vehicle `findOwnershipSharesAsOf`
 * that was `getVehicleMonthReport`'s own share of the subrequest fan-out
 * behind a live 500 (`GET /api/partner/{userId}`, 79 subrequests for one
 * six-vehicle business against Workers Free's 50 ceiling). Valid only when
 * every vehicle in the batch shares the same `asOfDate` — true for both
 * current callers (`getVehicleMonthReport`'s one period end,
 * `getVehicleYearReport`'s one window end), never true across periods,
 * which is why `sumAllTimeEarnedForUser`'s own per-period loop reads its
 * ownership history separately rather than calling this once per period.
 *
 * Explicitly ordered by `id` (UUIDv7, so insertion order): `splitInteger`
 * (packages/shared) breaks a remainder tie by array position — "the
 * earlier index wins" — so the order shares arrive in is part of the money
 * result, not incidental, and an unordered `SELECT` leaves that to
 * whatever the query planner happens to pick.
 */
export async function findOwnershipSharesAsOfBulk(
  db: ReadDb,
  vehicleIds: string[],
  asOfDate: string,
): Promise<Map<string, OwnershipShareRow[]>> {
  const out = new Map<string, OwnershipShareRow[]>(vehicleIds.map((id) => [id, []]));
  if (vehicleIds.length === 0) return out;

  const rows = await db
    .select({
      id: ownershipShare.id,
      vehicleId: ownershipShare.vehicleId,
      userId: ownershipShare.userId,
      shareBp: ownershipShare.shareBp,
    })
    .from(ownershipShare)
    .where(
      and(
        inArray(ownershipShare.vehicleId, vehicleIds),
        lte(ownershipShare.effectiveFrom, asOfDate),
        sql`(${ownershipShare.effectiveTo} IS NULL OR ${ownershipShare.effectiveTo} >= ${asOfDate})`,
      ),
    )
    .orderBy(ownershipShare.id);
  for (const r of rows) {
    const existing = out.get(r.vehicleId) ?? [];
    existing.push({ userId: r.userId, shareBp: r.shareBp });
    out.set(r.vehicleId, existing);
  }
  return out;
}

export interface OwnershipShareHistoryRow extends OwnershipShareRow {
  effectiveFrom: string;
  effectiveTo: string | null;
}

/**
 * GAP-145: `sumAllTimeEarnedForUser`'s own read — every ownership-share row
 * that has ever existed for `vehicleIds`, one query, rather than one
 * `findOwnershipSharesAsOf`-shaped call per accounting period. INV-16's
 * effective-dating is evaluated in memory per period afterward, since a
 * vehicle's ownership can change between periods and each period's own
 * profit must split by whoever owned it as of *that* period's end — the
 * whole reason GAP-74 replays every period rather than reading one current
 * split. Same explicit `id` order as `findOwnershipSharesAsOfBulk`, for the
 * same `splitInteger` tie-break reason.
 */
export async function listOwnershipShareHistoryForVehicles(
  db: ReadDb,
  vehicleIds: string[],
): Promise<Map<string, OwnershipShareHistoryRow[]>> {
  const out = new Map<string, OwnershipShareHistoryRow[]>(vehicleIds.map((id) => [id, []]));
  if (vehicleIds.length === 0) return out;

  const rows = await db
    .select({
      id: ownershipShare.id,
      vehicleId: ownershipShare.vehicleId,
      userId: ownershipShare.userId,
      shareBp: ownershipShare.shareBp,
      effectiveFrom: ownershipShare.effectiveFrom,
      effectiveTo: ownershipShare.effectiveTo,
    })
    .from(ownershipShare)
    .where(inArray(ownershipShare.vehicleId, vehicleIds))
    .orderBy(ownershipShare.id);
  for (const r of rows) {
    const existing = out.get(r.vehicleId) ?? [];
    existing.push({
      userId: r.userId,
      shareBp: r.shareBp,
      effectiveFrom: r.effectiveFrom,
      effectiveTo: r.effectiveTo,
    });
    out.set(r.vehicleId, existing);
  }
  return out;
}

/** UC-71: every closed trip for this business, with what a ranking needs — the cost sum and the two odometer readings, each fetched in one bulk query rather than one per trip. */
export interface ClosedTripForReport {
  id: string;
  vehicleId: string;
  agreedAmountMinor: bigint;
  driverFeeMinor: bigint;
  costsMinor: bigint;
  distanceKm: number | null;
}

export async function listClosedTripsForReport(
  db: ReadDb,
  businessId: string,
): Promise<ClosedTripForReport[]> {
  const trips = await db
    .select({
      id: trip.id,
      vehicleId: trip.vehicleId,
      agreedAmountMinor: trip.agreedAmountMinor,
      driverFeeMinor: trip.driverFeeMinor,
      openingOdometerId: trip.openingOdometerId,
      closingOdometerId: trip.closingOdometerId,
    })
    .from(trip)
    .where(and(eq(trip.businessId, businessId), eq(trip.status, "closed")));
  if (trips.length === 0) return [];

  const tripIds = trips.map((t) => t.id);
  const costRows = await db
    .select({ tripId: expense.tripId, amountMinor: sql<string>`SUM(${expense.amountMinor})` })
    .from(expense)
    .where(
      and(inArray(expense.tripId, tripIds), eq(expense.borneBy, "us"), isNull(expense.voidedAt)),
    )
    .groupBy(expense.tripId);
  const costByTrip = new Map(costRows.map((r) => [r.tripId, BigInt(r.amountMinor)]));

  const odometerIds = trips
    .flatMap((t) => [t.openingOdometerId, t.closingOdometerId])
    .filter((id): id is string => id !== null);
  const odometerRows =
    odometerIds.length > 0
      ? await db
          .select({ id: odometerReading.id, readingKm: odometerReading.readingKm })
          .from(odometerReading)
          .where(inArray(odometerReading.id, odometerIds))
      : [];
  const kmById = new Map(odometerRows.map((r) => [r.id, r.readingKm]));

  return trips.map((t) => {
    const openingKm =
      t.openingOdometerId !== null ? (kmById.get(t.openingOdometerId) ?? null) : null;
    const closingKm =
      t.closingOdometerId !== null ? (kmById.get(t.closingOdometerId) ?? null) : null;
    return {
      id: t.id,
      vehicleId: t.vehicleId,
      agreedAmountMinor: t.agreedAmountMinor,
      driverFeeMinor: t.driverFeeMinor,
      // eslint-disable-next-line no-restricted-syntax -- allow: no expense row for this trip is a real zero cost, not a missing figure (W-56 governs an unknown, not an absent one)
      costsMinor: costByTrip.get(t.id) ?? 0n,
      distanceKm: openingKm !== null && closingKm !== null ? closingKm - openingKm : null,
    };
  });
}

/** UC-72: fuel efficiency only for `borne_by = 'us'` fuel — his own fuel on a daily lease has no litres you can trust (W-20). Grouped by vehicle; ordered by date so the caller can read it as a fill-to-fill series and pair each fill against the one before it. */
export interface FuelFillForReport {
  vehicleId: string;
  spentOn: string;
  amountMinor: bigint;
  litres: number | null;
  readingKm: number | null;
}

export async function listUsBoughtFuelFills(
  db: ReadDb,
  businessId: string,
  vehicleId: string,
  from: string,
  to: string,
): Promise<FuelFillForReport[]> {
  const rows = await db
    .select({
      vehicleId: expense.vehicleId,
      spentOn: expense.spentOn,
      amountMinor: expense.amountMinor,
      litres: expense.litres,
      odometerReadingId: expense.odometerReadingId,
    })
    .from(expense)
    .where(
      and(
        eq(expense.businessId, businessId),
        eq(expense.vehicleId, vehicleId),
        eq(expense.category, "fuel"),
        eq(expense.borneBy, "us"),
        isNull(expense.voidedAt),
        gte(expense.spentOn, from),
        lte(expense.spentOn, to),
      ),
    )
    .orderBy(asc(expense.spentOn));

  const readingIds = rows.map((r) => r.odometerReadingId).filter((id): id is string => id !== null);
  const readingRows =
    readingIds.length > 0
      ? await db
          .select({ id: odometerReading.id, readingKm: odometerReading.readingKm })
          .from(odometerReading)
          .where(inArray(odometerReading.id, readingIds))
      : [];
  const kmById = new Map(readingRows.map((r) => [r.id, r.readingKm]));

  return rows.map((r) => ({
    vehicleId: r.vehicleId as string,
    spentOn: r.spentOn,
    amountMinor: r.amountMinor,
    litres: r.litres,
    readingKm: r.odometerReadingId !== null ? (kmById.get(r.odometerReadingId) ?? null) : null,
  }));
}

/** UC-74/DM §15, reproduced verbatim: one row per party. `written_off` obligations are already excluded by the `status IN ('pending','part_paid')` filter — the entire point of writing one off. */
export interface ReceivableRow {
  partyType: "customer" | "driver" | "partner";
  partyId: string;
  outstandingMinor: bigint;
  oldestDueOn: string;
}

export async function listReceivables(db: ReadDb, businessId: string): Promise<ReceivableRow[]> {
  const rows = await db
    .select({
      partyType: obligation.partyType,
      partyCustomerId: obligation.partyCustomerId,
      partyDriverId: obligation.partyDriverId,
      partyUserId: obligation.partyUserId,
      // GAP-203/H-1/D2: a written-off portion is never collectible, so it is
      // never "outstanding" here either.
      outstandingMinor: sql<string>`SUM(${obligation.amountMinor} - ${obligation.settledMinor} - ${obligation.waivedMinor} - ${obligation.writtenOffMinor})`,
      oldestDueOn: sql<string>`MIN(${obligation.effectiveDueOn})`,
    })
    .from(obligation)
    .where(
      and(
        eq(obligation.businessId, businessId),
        eq(obligation.direction, "owed_to_us"),
        sql`${obligation.status} IN ('pending', 'part_paid')`,
        isNull(obligation.voidedAt),
      ),
    )
    .groupBy(
      obligation.partyType,
      obligation.partyCustomerId,
      obligation.partyDriverId,
      obligation.partyUserId,
    );
  return rows.map((r) => ({
    partyType: r.partyType as "customer" | "driver" | "partner",
    partyId: (r.partyCustomerId ?? r.partyDriverId ?? r.partyUserId) as string,
    outstandingMinor: BigInt(r.outstandingMinor),
    oldestDueOn: r.oldestDueOn,
  }));
}

/** UC-78/DM §15, reproduced verbatim: each obligation ages on its own date; the party total is the sum of its buckets, never a bucket of its sum (the report's own correctness question). `asOfDate` is the business date, passed in as a parameter — the server's own clock/timezone never enters into it (CLAUDE.md → Time). */
export interface AgeingRow {
  partyType: "customer" | "driver" | "partner";
  partyId: string;
  bucket: "current" | "1-30" | "31-60" | "61-90" | "over-90";
  outstandingMinor: bigint;
}

export async function listAgeingBuckets(
  db: ReadDb,
  businessId: string,
  asOfDate: string,
): Promise<AgeingRow[]> {
  // GAP-179/B27: bucketed and summed in Postgres rather than fetching every
  // outstanding obligation into the Worker and folding it in JS (TS §7's
  // bounded-CPU rule) — this read grows with the receivables ledger, not with
  // the fleet, so it is the one on this report that gets slower over time.
  //
  // `asOfDate` stays a bound parameter and is cast `::date` here — **never
  // `CURRENT_DATE`**, which Postgres evaluates in the server's timezone
  // (CLAUDE.md → Time). `date - date` in Postgres yields whole days as an
  // integer, which is exactly what the JS `Date.parse` subtraction this
  // replaces was computing, without the millisecond arithmetic.
  //
  // The `> 0` filter sits in the inner query, before grouping, because that
  // is where it was: an obligation already settled or waived to nothing is
  // dropped as a row, not netted against its party's other rows.
  const result = await db.execute<{
    party_type: string;
    party_id: string;
    bucket: string;
    outstanding_minor: string;
  }>(sql`
    SELECT party_type, party_id, bucket, SUM(outstanding) AS outstanding_minor
      FROM (
        SELECT
          party_type,
          COALESCE(party_customer_id, party_driver_id, party_user_id) AS party_id,
          CASE
            WHEN ${asOfDate}::date - effective_due_on <= 0  THEN 'current'
            WHEN ${asOfDate}::date - effective_due_on <= 30 THEN '1-30'
            WHEN ${asOfDate}::date - effective_due_on <= 60 THEN '31-60'
            WHEN ${asOfDate}::date - effective_due_on <= 90 THEN '61-90'
            ELSE 'over-90'
          END AS bucket,
          CASE
            WHEN ${asOfDate}::date - effective_due_on <= 0  THEN 0
            WHEN ${asOfDate}::date - effective_due_on <= 30 THEN 1
            WHEN ${asOfDate}::date - effective_due_on <= 60 THEN 2
            WHEN ${asOfDate}::date - effective_due_on <= 90 THEN 3
            ELSE 4
          END AS bucket_rank,
          amount_minor - settled_minor - waived_minor - written_off_minor AS outstanding
        FROM obligation
        WHERE business_id = ${businessId}
          AND direction = 'owed_to_us'
          AND status IN ('pending', 'part_paid')
          AND voided_at IS NULL
          AND amount_minor - settled_minor - waived_minor - written_off_minor > 0
      ) aged
     GROUP BY party_type, party_id, bucket, bucket_rank
     ORDER BY party_type, party_id, bucket_rank
  `);

  return result.rows.map((r) => ({
    partyType: r.party_type as AgeingRow["partyType"],
    partyId: r.party_id,
    bucket: r.bucket as AgeingRow["bucket"],
    outstandingMinor: BigInt(r.outstanding_minor),
  }));
}

/**
 * UC-75/DM §15. `heldMinor = received − paid − banked − advanced`: field cash
 * this partner is physically holding right now, from every transaction where
 * he was the one handling money — a customer/driver payment collected
 * (`received`) or paid out on the spot (`paid`, UC-50 "pay the driver" —
 * NH-2/GAP-201: this direction existed in `payment` since P4 and was never
 * read here, so cash a partner handed straight to a driver read as though he
 * still held it), minus what he's since banked or advanced. `status <>
 * 'reversed'` (M-7/GAP-201), not `'active'`: a `'corrected'` payment's
 * `amount_minor` already holds the true remaining figure (DM §10.2/§14), and
 * excluding it here understated held cash by the whole original amount
 * instead of just the corrected-away difference.
 *
 * Deliberately **not** reduced by `partner_payout` — UC-67 states "Holding"
 * and "Taken out" as two separate lines, not one netted against the other,
 * and `holdingMinor` is tested to stay unmoved by a payout/settlement
 * (`partner-summary.test.ts`): a payout is drawn against the business's
 * broader cash position, not against this specific field float. See
 * `sumPartnerPayoutsForBusiness` below, subtracted only where UC-109's
 * business-wide "safe to take out" figure is computed.
 *
 * Deposits are deliberately not part of this figure either — a liability
 * shown beside it, never netted in (§6.13).
 */
export interface PartnerCashRow {
  userId: string;
  displayName: string | null;
  heldMinor: bigint;
}

export async function listPartnerCashPositions(
  db: ReadDb,
  businessId: string,
): Promise<PartnerCashRow[]> {
  const memberRows = await db
    .select({ userId: businessMember.userId })
    .from(businessMember)
    .where(and(eq(businessMember.businessId, businessId), isNull(businessMember.revokedAt)));
  const userIds = memberRows.map((r) => r.userId);
  if (userIds.length === 0) return [];

  const users = await db
    .select({ id: appUser.id, displayName: appUser.displayName })
    .from(appUser)
    .where(inArray(appUser.id, userIds));

  const receivedRows = await db
    .select({
      uid: payment.handledByUserId,
      total: sql<string>`SUM(${payment.amountMinor})`,
    })
    .from(payment)
    .where(
      and(
        eq(payment.businessId, businessId),
        eq(payment.direction, "received"),
        ne(payment.status, "reversed"),
        inArray(payment.handledByUserId, userIds),
      ),
    )
    .groupBy(payment.handledByUserId);
  const receivedByUser = new Map(receivedRows.map((r) => [r.uid, BigInt(r.total)]));

  const paidRows = await db
    .select({
      uid: payment.handledByUserId,
      total: sql<string>`SUM(${payment.amountMinor})`,
    })
    .from(payment)
    .where(
      and(
        eq(payment.businessId, businessId),
        eq(payment.direction, "paid"),
        ne(payment.status, "reversed"),
        inArray(payment.handledByUserId, userIds),
      ),
    )
    .groupBy(payment.handledByUserId);
  const paidByUser = new Map(paidRows.map((r) => [r.uid, BigInt(r.total)]));

  const bankedRows = await db
    .select({
      uid: bankingEvent.fromUserId,
      total: sql<string>`SUM(${bankingEvent.amountCountedMinor})`,
    })
    .from(bankingEvent)
    .where(and(eq(bankingEvent.businessId, businessId), isNull(bankingEvent.voidedAt)))
    .groupBy(bankingEvent.fromUserId);
  const bankedByUser = new Map(bankedRows.map((r) => [r.uid, BigInt(r.total)]));

  const advancedRows = await db
    .select({
      uid: advance.issuedByUserId,
      total: sql<string>`SUM(${advance.amountMinor})`,
    })
    .from(advance)
    .where(
      and(
        eq(advance.businessId, businessId),
        ne(advance.status, "settled"),
        isNull(advance.voidedAt),
      ),
    )
    .groupBy(advance.issuedByUserId);
  const advancedByUser = new Map(advancedRows.map((r) => [r.uid, BigInt(r.total)]));

  // allow: a partner with no rows in one of these four sums genuinely moved nothing in that category — a real zero, not a missing figure (W-56)
  return users.map((u) => {
    const received = receivedByUser.get(u.id) ?? 0n; // eslint-disable-line no-restricted-syntax -- see the allow note above
    const paid = paidByUser.get(u.id) ?? 0n; // eslint-disable-line no-restricted-syntax -- see the allow note above
    const banked = bankedByUser.get(u.id) ?? 0n; // eslint-disable-line no-restricted-syntax -- see the allow note above
    const advanced = advancedByUser.get(u.id) ?? 0n; // eslint-disable-line no-restricted-syntax -- see the allow note above
    return {
      userId: u.id,
      displayName: u.displayName,
      heldMinor: received - paid - banked - advanced,
    };
  });
}

/**
 * GAP-201/NH-1: how much of the business's cash has already left it for a
 * partner — every live `partner_payout` row, business-wide, all three kinds
 * (`payout`, `partner_settlement`, `loan_on_behalf`). Each kind is real cash
 * leaving the business for a partner's own account, whether it's an ordinary
 * distribution, squaring the W-52 current account, or the business paying a
 * lender on a named owner's behalf (`domain/vehicle-loan.ts`'s "the whole
 * payment is a drawing against his own debt") — none of the three is a
 * transfer between two spots business cash still sits in (contrast
 * `banking_event`, UC-65).
 *
 * Subtracted only where UC-109's own "cash on hand and in bank" figure is
 * computed (`getDistributableCashReport`) — never from `listPartnerCashPositions`'s
 * per-partner `heldMinor` above, which UC-67 states as a separate line from
 * "Taken out" and which a payout is drawn against the business's broader
 * position, not against one partner's own field float.
 */
export async function sumPartnerPayoutsForBusiness(
  db: ReadDb,
  businessId: string,
): Promise<bigint> {
  // Summed in Postgres, not JS (TS §7's bounded-CPU rule, the same reason
  // `sumEarnedForVehicleMonth` above aggregates rather than reducing): a
  // business's `partner_payout` rows only ever accumulate, and this report
  // is read on every home screen. `COALESCE(…, 0)` is load-bearing — `SUM()`
  // over zero rows is NULL, and a business that has never paid a partner out
  // must read `0n` here, not blow up on a null. `singleAggregateTotal` is
  // what keeps that honest zero apart from a missing row (W-56): the first
  // is a fact, the second means the query is broken and must throw.
  const rows = await db
    .select({ total: sql<string>`COALESCE(SUM(${partnerPayout.amountMinor}), 0)` })
    .from(partnerPayout)
    .where(and(eq(partnerPayout.businessId, businessId), isNull(partnerPayout.voidedAt)));
  return singleAggregateTotal(rows);
}

/** GAP-70/DM §15: the same `banking_event` rows `listPartnerCashPositions` already subtracts, regrouped by destination — no enum, `destination` is free text a manager types once and reuses (F-7.4). */
export interface BankedRow {
  destination: string;
  heldMinor: bigint;
}

export async function listBankedByDestination(
  db: ReadDb,
  businessId: string,
): Promise<BankedRow[]> {
  const rows = await db
    .select({
      destination: bankingEvent.destination,
      total: sql<string>`SUM(${bankingEvent.amountCountedMinor})`,
    })
    .from(bankingEvent)
    .where(and(eq(bankingEvent.businessId, businessId), isNull(bankingEvent.voidedAt)))
    .groupBy(bankingEvent.destination);
  return rows.map((r) => ({ destination: r.destination, heldMinor: BigInt(r.total) }));
}

/**
 * GAP-70/DM §15: the same unsettled-advance rows `listPartnerCashPositions`
 * already subtracts, regrouped by who is holding the cash rather than who
 * issued it. Kept arithmetically consistent with that query's own
 * simplification — a `part_settled` advance counts at its full
 * `amount_minor` here too, not netted against `advance_settlement`
 * (correcting that underlying simplification is a separate question, DM
 * §15's own stated reason for not doing it here).
 */
export interface DriverAdvanceRow {
  driverId: string;
  driverName: string | null;
  outstandingMinor: bigint;
}

export async function listAdvancesOutstandingByDriver(
  db: ReadDb,
  businessId: string,
): Promise<DriverAdvanceRow[]> {
  const rows = await db
    .select({
      driverId: driver.id,
      driverName: driver.name,
      total: sql<string>`SUM(${advance.amountMinor})`,
    })
    .from(advance)
    .innerJoin(driver, eq(driver.id, advance.driverId))
    .where(
      and(
        eq(advance.businessId, businessId),
        ne(advance.status, "settled"),
        isNull(advance.voidedAt),
      ),
    )
    .groupBy(driver.id, driver.name);
  return rows.map((r) => ({
    driverId: r.driverId,
    driverName: r.driverName,
    outstandingMinor: BigInt(r.total),
  }));
}

/**
 * Deposits held — the liability shown *beside* the cash position (§6.13),
 * never netted into `listPartnerCashPositions`'s own figure. DM §10.4's own
 * design: the held balance is the SUM of a deposit's movements, never a
 * stored column this read could go stale against — `sumDepositMovementsBulk`
 * (queries/driver-money.ts) is the one place that sign logic lives, reused
 * here rather than re-derived.
 *
 * L-3: originally one query per deposit in a loop — the exact N+1 shape
 * GAP-145 already found and fixed on a different endpoint, at 79
 * subrequests against Workers Free's 50-subrequest ceiling. Two queries
 * total now, regardless of how many deposits are currently held.
 */
export async function sumDepositsHeld(db: ReadDb, businessId: string): Promise<bigint> {
  const rows = await db
    .select({ id: deposit.id })
    .from(deposit)
    .where(
      and(eq(deposit.businessId, businessId), sql`${deposit.status} IN ('held', 'hold_window')`),
    );
  const sums = await sumDepositMovementsBulk(
    db,
    rows.map((r) => r.id),
  );
  let total = 0n;
  for (const amount of sums.values()) total += amount;
  return total;
}

/** UC-76/DM §15, reproduced verbatim: off-pattern days have no row at all (§1.2 B), so `not_scheduled` is excluded by construction and charter days are excluded by the `state <> 'paused_for_trip'` filter — the denominator is `ran + lost` and cannot be inflated by either. */
export interface LostDaysRow {
  driverId: string;
  lost: number;
  ran: number;
  leaseEligible: number;
  lostValueMinor: bigint;
  weekday: number;
}

export async function listLostDays(
  db: ReadDb,
  businessId: string,
  from: string,
  to: string,
): Promise<LostDaysRow[]> {
  const rows = await db
    .select({
      driverId: dayRecord.driverId,

      lost: sql<number>`COUNT(*) FILTER (WHERE ${dayRecord.state} = 'did_not_run')::int`,

      ran: sql<number>`COUNT(*) FILTER (WHERE ${dayRecord.state} LIKE 'ran_%')::int`,

      // GAP-147/REV-2026-08-19-03: day_record.state has six values; the
      // WHERE clause below only excludes 'paused_for_trip', so a still-open
      // (unconfirmed) day was counted into this denominator too —
      // ran + lost + open, not ran + lost, which reads better than the
      // confirmed facts support for as long as the range contains an
      // unconfirmed day. Filtered to exactly the two counted states above.
      leaseEligible: sql<number>`COUNT(*) FILTER (WHERE ${dayRecord.state} = 'did_not_run' OR ${dayRecord.state} LIKE 'ran_%')::int`,
      lostValueMinor: sql<string>`COALESCE(SUM(${dayRecord.expectedMinor}) FILTER (WHERE ${dayRecord.state} = 'did_not_run'), 0)`,

      weekday: sql<number>`EXTRACT(dow FROM ${dayRecord.businessDate})::int`,
    })
    .from(dayRecord)
    .where(
      and(
        eq(dayRecord.businessId, businessId),
        gte(dayRecord.businessDate, from),
        lte(dayRecord.businessDate, to),
        ne(dayRecord.state, "paused_for_trip"),
        isNull(dayRecord.voidedAt), // GAP-118: a stale card off a changed driver is not that driver's ran/lost day
      ),
    )
    .groupBy(dayRecord.driverId, sql`EXTRACT(dow FROM ${dayRecord.businessDate})`)
    // GAP-147: a (driver, weekday) bucket made up entirely of still-open
    // days now has leaseEligible = 0 — correctly, since nothing here is
    // confirmed yet, but a bare "0 / 0" is a number, not the "not
    // available" W-56 asks for. Dropped from the result rather than shown,
    // the same absence-not-a-manufactured-zero reasoning this file's own
    // month variant already documents below.
    .having(
      sql`COUNT(*) FILTER (WHERE ${dayRecord.state} = 'did_not_run' OR ${dayRecord.state} LIKE 'ran_%') > 0`,
    );
  return rows.map((r) => ({ ...r, lostValueMinor: BigInt(r.lostValueMinor) }));
}

/** GAP-71/DM §15: the same rows as `listLostDays`, regrouped by calendar month instead of weekday — UI §11.1's primary form for UC-76 ("column per month"). `to_char` rather than `date_trunc`: the report reads a plain string bucket, not a timestamp, and a driver with no lost days in a given month simply has no row for it (W-56 — the correct absence, not a manufactured zero). */
export interface LostDaysMonthRow {
  driverId: string;
  lost: number;
  ran: number;
  leaseEligible: number;
  lostValueMinor: bigint;
  month: string;
}

export async function listLostDaysByMonth(
  db: ReadDb,
  businessId: string,
  from: string,
  to: string,
): Promise<LostDaysMonthRow[]> {
  const rows = await db
    .select({
      driverId: dayRecord.driverId,
      lost: sql<number>`COUNT(*) FILTER (WHERE ${dayRecord.state} = 'did_not_run')::int`,
      ran: sql<number>`COUNT(*) FILTER (WHERE ${dayRecord.state} LIKE 'ran_%')::int`,
      // GAP-147/REV-2026-08-19-03: see listLostDays's own comment — a
      // still-open day was counted into this denominator too before this
      // fix (ran + lost + open, not ran + lost).
      leaseEligible: sql<number>`COUNT(*) FILTER (WHERE ${dayRecord.state} = 'did_not_run' OR ${dayRecord.state} LIKE 'ran_%')::int`,
      lostValueMinor: sql<string>`COALESCE(SUM(${dayRecord.expectedMinor}) FILTER (WHERE ${dayRecord.state} = 'did_not_run'), 0)`,
      month: sql<string>`to_char(${dayRecord.businessDate}, 'YYYY-MM')`,
    })
    .from(dayRecord)
    .where(
      and(
        eq(dayRecord.businessId, businessId),
        gte(dayRecord.businessDate, from),
        lte(dayRecord.businessDate, to),
        ne(dayRecord.state, "paused_for_trip"),
        isNull(dayRecord.voidedAt), // GAP-118: a stale card off a changed driver is not that driver's ran/lost day
      ),
    )
    .groupBy(dayRecord.driverId, sql`to_char(${dayRecord.businessDate}, 'YYYY-MM')`)
    // GAP-147: see listLostDays's own comment — a month bucket made up
    // entirely of still-open days is dropped rather than shown as "0 / 0".
    .having(
      sql`COUNT(*) FILTER (WHERE ${dayRecord.state} = 'did_not_run' OR ${dayRecord.state} LIKE 'ran_%') > 0`,
    );
  return rows.map((r) => ({ ...r, lostValueMinor: BigInt(r.lostValueMinor) }));
}

/** GAP-71/DM §15: lost days only, grouped by `lost_reason` — CHECK-constrained non-null whenever `state = 'did_not_run'` (§7), so nothing this query touches can be `NULL` by construction. */
export interface LostDaysReasonRow {
  driverId: string;
  reason: string;
  lost: number;
  lostValueMinor: bigint;
}

export async function listLostDaysByReason(
  db: ReadDb,
  businessId: string,
  from: string,
  to: string,
): Promise<LostDaysReasonRow[]> {
  const rows = await db
    .select({
      driverId: dayRecord.driverId,
      reason: dayRecord.lostReason,
      lost: sql<number>`COUNT(*)::int`,
      lostValueMinor: sql<string>`COALESCE(SUM(${dayRecord.expectedMinor}), 0)`,
    })
    .from(dayRecord)
    .where(
      and(
        eq(dayRecord.businessId, businessId),
        gte(dayRecord.businessDate, from),
        lte(dayRecord.businessDate, to),
        eq(dayRecord.state, "did_not_run"),
        isNull(dayRecord.voidedAt), // GAP-118: a stale card off a changed driver is not that driver's lost day
      ),
    )
    .groupBy(dayRecord.driverId, dayRecord.lostReason);
  // allow: lost_reason is NOT NULL whenever state = 'did_not_run' (CHECK, DM §7) — the WHERE clause above guarantees every row's reason is non-null
  return rows.map((r) => ({
    ...r,
    reason: r.reason as string,
    lostValueMinor: BigInt(r.lostValueMinor),
  }));
}

/**
 * UC-77: every waiver you chose to give (`waiver`/`auto_waiver`/`goodwill`),
 * never pooled with a write-off (W-28) — a write-off is reported entirely
 * separately, from `write_off`, not this table.
 *
 * GAP-72: `from`/`to` are business dates, `created_at` is `timestamptz` —
 * comparing them directly (as this query did before) tests `to` at UTC
 * midnight, silently dropping the whole last day of every window, and
 * windows the business's own day against UTC rather than `timezone`
 * (CLAUDE.md → Time: never compare a business date to a bare timestamp).
 *
 * **`::date AT TIME ZONE tz` is not the fix it looks like** — verified
 * directly against Postgres, not assumed: `date AT TIME ZONE tz` first
 * upcasts the `date` to `timestamptz` at the *session's* zone (UTC on
 * this connection), then reinterprets that instant's wall-clock time in
 * `tz`, landing on the wrong value entirely (`pg_typeof` even reports the
 * result as `timestamp`, not `timestamptz` — a sign this was resolving to
 * a different overload than intended). Casting to a bare `::timestamp`
 * first — genuinely naive, no zone attached — is what makes `AT TIME
 * ZONE tz` read it as *that* wall-clock time *in* `tz` and convert
 * correctly to the equivalent `timestamptz`. `interval '1 day'` on the
 * upper bound for the same reason: `timestamp + integer` is not valid,
 * where `date + integer` silently was, on the wrong type.
 */
export interface GoodwillByTypeRow {
  adjustmentType: string;
  totalMinor: bigint;
}

/**
 * GAP-73: windows on `occurred_on` (migration 0017), the business date the
 * waiver was actually given — `created_at` was when the row was inserted,
 * which is a different date whenever U-8's "any record can be entered for a
 * past date" applies, exactly as GAP-56 was for `expense.spent_on` before
 * it. `occurred_on` is a plain `date`; no `AT TIME ZONE` conversion is
 * needed the way `created_at`'s `timestamptz` required, since the column is
 * already a business date, not an instant to localise.
 *
 * Grouped by `adjustment_type` — the real enum every row already carries —
 * rather than the sparse free-text `reason` column.
 *
 * `-sign * amount_minor` per row, not the bare (always-positive)
 * `amount_minor`: a `waiver`/`auto_waiver` is always `sign = -1` (the wire
 * schema's own `.refine()`, DM §10.3), so `-sign * amount_minor` is
 * `+amount_minor` — the waived amount, as goodwill given should read. A
 * free-standing `goodwill` adjustment can carry either sign (F-2.4's
 * general "adjustment ± with a reason"); `sign = -1` there is a discount —
 * goodwill given, same positive contribution — while `sign = 1` is an
 * increase, which the old bare sum counted as goodwill given regardless of
 * direction. The uniform `-sign * amount_minor` formula treats a `sign = 1`
 * entry against one of the three types as clawing back goodwill previously
 * given, not adding to it.
 */
export async function sumGoodwillGiven(
  db: ReadDb,
  businessId: string,
  from: string,
  to: string,
): Promise<GoodwillByTypeRow[]> {
  const rows = await db
    .select({
      adjustmentType: adjustment.adjustmentType,
      totalMinor: sql<string>`SUM(-${adjustment.sign} * ${adjustment.amountMinor})`,
    })
    .from(adjustment)
    .where(
      and(
        eq(adjustment.businessId, businessId),
        sql`${adjustment.adjustmentType} IN ('waiver', 'auto_waiver', 'goodwill')`,
        isNull(adjustment.voidedAt),
        gte(adjustment.occurredOn, from),
        lte(adjustment.occurredOn, to),
      ),
    )
    .groupBy(adjustment.adjustmentType);
  return rows.map((r) => ({ adjustmentType: r.adjustmentType, totalMinor: BigInt(r.totalMinor) }));
}

/** UC-79: a day is "earning" if it ran on a daily lease — everything else on this vehicle's own daily-lease calendar in range is idle or off-road, decided elsewhere. */
export async function countEarningDaysForVehicle(
  db: ReadDb,
  businessId: string,
  vehicleId: string,
  from: string,
  to: string,
): Promise<{ ranDays: number; lostDays: number }> {
  const rows = await db
    .select({
      ranDays: sql<number>`COUNT(*) FILTER (WHERE ${dayRecord.state} LIKE 'ran_%')::int`,

      lostDays: sql<number>`COUNT(*) FILTER (WHERE ${dayRecord.state} = 'did_not_run')::int`,
    })
    .from(dayRecord)
    .where(
      and(
        eq(dayRecord.businessId, businessId),
        eq(dayRecord.vehicleId, vehicleId),
        gte(dayRecord.businessDate, from),
        lte(dayRecord.businessDate, to),
        isNull(dayRecord.voidedAt), // GAP-118: a stale card off a changed driver is not this vehicle's ran/lost day either
      ),
    );
  return rows[0] ?? { ranDays: 0, lostDays: 0 };
}

/**
 * UC-79: lease days (arrangement 'A') and trip days (arrangement 'C') both
 * count as "earning" — read from `vehicle_day_allocation`'s own arrangement
 * column rather than re-derived, since that table is already the single
 * source for occupancy (P6).
 *
 * **GAP-180/B2: `voided_at IS NULL` was missing here**, so a voided
 * allocation still counted as an earning day and overstated UC-79
 * utilisation. D-11/W-58 — a voided day is a freed day; the ran/lost read
 * directly above this one already filtered voided rows for exactly that
 * reason under GAP-118, and this query was missed. A day count, not money:
 * it moves no figure the golden fixtures pin.
 */
export async function countAllocatedDaysForVehicle(
  db: ReadDb,
  businessId: string,
  vehicleId: string,
  arrangement: "A" | "C",
  from: string,
  to: string,
): Promise<number> {
  const rows = await db.execute<{ count: string }>(sql`
    SELECT COUNT(*) AS count FROM vehicle_day_allocation
     WHERE business_id = ${businessId} AND vehicle_id = ${vehicleId}
       AND business_date BETWEEN ${from} AND ${to}
       AND arrangement = ${arrangement} AND is_hold = false
       AND voided_at IS NULL
  `);
  // eslint-disable-next-line no-restricted-syntax -- a day count, not money
  return Number(rows.rows[0]?.count ?? "0");
}

/**
 * UC-79's "days off the road": an incident's own `off_road_from`/`off_road_to`
 * range, clipped to `[from, to]` and summed — an incident with no off-road
 * window recorded (`continue`, the default treatment) contributes nothing.
 */
export interface OffRoadRangeRow {
  offRoadFrom: string;
  offRoadTo: string;
}

export async function listOffRoadRangesForVehicle(
  db: ReadDb,
  businessId: string,
  vehicleId: string,
  from: string,
  to: string,
): Promise<OffRoadRangeRow[]> {
  const rows = await db
    .select({ offRoadFrom: incident.offRoadFrom, offRoadTo: incident.offRoadTo })
    .from(incident)
    .where(
      and(
        eq(incident.businessId, businessId),
        eq(incident.vehicleId, vehicleId),
        sql`${incident.offRoadFrom} IS NOT NULL AND ${incident.offRoadTo} IS NOT NULL`,
        lte(incident.offRoadFrom, to),
        gte(incident.offRoadTo, from),
      ),
    );
  return rows as OffRoadRangeRow[];
}

/**
 * F-1.10/GAP-26: UC-79's second off-road source — every live
 * `vehicle_unavailability` range overlapping `[from, to]`, clipped to the
 * window here (an open-ended outage has no far edge to clip in SQL, so a
 * `NULL unavailable_to` reads as `to` — "still off the road at the end of
 * this window," never further). Deliberately the same `OffRoadRangeRow`
 * shape as `listOffRoadRangesForVehicle` so the domain layer can merge both
 * sources' days without caring which table a range came from.
 */
export async function listVehicleUnavailabilityRangesForVehicle(
  db: ReadDb,
  businessId: string,
  vehicleId: string,
  from: string,
  to: string,
): Promise<OffRoadRangeRow[]> {
  const rows = await db
    .select({
      offRoadFrom: vehicleUnavailability.unavailableFrom,
      offRoadTo: sql<string>`least(coalesce(${vehicleUnavailability.unavailableTo}, ${to}), ${to})`,
    })
    .from(vehicleUnavailability)
    .where(
      and(
        eq(vehicleUnavailability.businessId, businessId),
        eq(vehicleUnavailability.vehicleId, vehicleId),
        isNull(vehicleUnavailability.voidedAt),
        lte(vehicleUnavailability.unavailableFrom, to),
        or(
          isNull(vehicleUnavailability.unavailableTo),
          gte(vehicleUnavailability.unavailableTo, from),
        ),
      ),
    );
  return rows;
}

/** For UC-74/76/78's own read: the customer/driver/partner name behind a receivable or ageing row — a convenience join the DM §15 queries themselves don't need, but a caller resolving a display list does. */
export async function findPartyNames(
  db: ReadDb,
  businessId: string,
  customerIds: string[],
  driverIds: string[],
  partnerUserIds: string[] = [],
): Promise<{
  customers: Map<string, string>;
  drivers: Map<string, string>;
  partners: Map<string, string | null>;
}> {
  const customerRows =
    customerIds.length > 0
      ? await db
          .select({ id: customer.id, name: customer.name })
          .from(customer)
          .where(and(eq(customer.businessId, businessId), inArray(customer.id, customerIds)))
      : [];
  const driverRows =
    driverIds.length > 0
      ? await db
          .select({ id: driver.id, name: driver.name })
          .from(driver)
          .where(and(eq(driver.businessId, businessId), inArray(driver.id, driverIds)))
      : [];
  const partnerRows =
    partnerUserIds.length > 0
      ? await db
          .select({ id: appUser.id, displayName: appUser.displayName })
          .from(appUser)
          .where(inArray(appUser.id, partnerUserIds))
      : [];
  return {
    customers: new Map(customerRows.map((r) => [r.id, r.name])),
    drivers: new Map(driverRows.map((r) => [r.id, r.name])),
    partners: new Map(partnerRows.map((r) => [r.id, r.displayName])),
  };
}

/** Scoped lookup for a report's own period boundaries — the server's clock/timezone never enters into it (IG §4.5/DM §15). */
export async function findPeriodBoundaries(
  db: ReadDb,
  businessId: string,
  periodId: string,
): Promise<{ periodStart: string; periodEnd: string; status: string } | undefined> {
  const rows = await db
    .select({
      periodStart: accountingPeriod.periodStart,
      periodEnd: accountingPeriod.periodEnd,
      status: accountingPeriod.status,
    })
    .from(accountingPeriod)
    .where(and(eq(accountingPeriod.id, periodId), eq(accountingPeriod.businessId, businessId)))
    .limit(1);
  return rows[0];
}

/**
 * GAP-251/DM §15: the date of each vehicle's first recorded entry, which is
 * what says it was in the fleet (owner's decision, 26 Dec 2026). A vehicle
 * with none has no key in the map. DM §15 lists every table that can name a
 * vehicle and why it is or is not here; a new one needs a line there and,
 * if it counts, an arm here.
 *
 * What the arms have in common: a live row a person's own record put there,
 * dated by the day it is about, never by when it was typed. Voided rows, a
 * trip that is only held or was cancelled, a draft lease, and a rental
 * cancelled before it started with what was written for it, are not entries.
 * A day record, a reading's assessment, a claim or a recovery always hangs
 * off a lease or an incident that is read here already.
 *
 * A charge has only a due date, which can be before the business kept its
 * books here (an opening balance) or after the month it is counted in, so it
 * is held inside the period the charge belongs to.
 *
 * One round trip for the whole fleet (GAP-145's subrequest ceiling).
 */
export async function findFirstEntryDatesBulk(
  db: ReadDb,
  businessId: string,
  vehicleIds: string[],
): Promise<Map<string, string>> {
  if (vehicleIds.length === 0) return new Map();
  const result = await db.execute<{ vehicle_id: string; first_on: string }>(sql`
    SELECT ${vehicle.id} AS vehicle_id, MIN(entry.on_date)::text AS first_on
    FROM ${vehicle}
    JOIN (
      SELECT o.vehicle_id, GREATEST(p.period_start, LEAST(o.due_on, p.period_end)) AS on_date
        FROM obligation o
        JOIN accounting_period p ON p.id = COALESCE(o.belongs_to_period_id, o.posted_period_id)
       WHERE o.voided_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM billing_period bp JOIN lease ON lease.id = bp.lease_id
                          WHERE o.source_type = 'billing_period' AND bp.id = o.source_id
                            AND ${RENTAL_NEVER_RAN})
      UNION ALL SELECT vehicle_id, spent_on FROM expense WHERE voided_at IS NULL
      UNION ALL SELECT vehicle_id, start_date FROM trip
                 WHERE status IN ('booked', 'in_progress', 'closed')
      UNION ALL SELECT vehicle_id, start_date FROM lease
                 WHERE status <> 'draft' AND ${RENTAL_NEVER_RAN} IS NOT TRUE
      UNION ALL SELECT vehicle_id, effective_from FROM daily_lease
      UNION ALL SELECT vehicle_id, occurred_on FROM incident
      UNION ALL SELECT vehicle_id, written_off_on FROM write_off WHERE voided_at IS NULL
      UNION ALL SELECT vehicle_id, contributed_on FROM capital_contribution
                 WHERE voided_at IS NULL
      UNION ALL SELECT vehicle_id, started_on FROM vehicle_loan
      UNION ALL SELECT l.vehicle_id, lp.paid_on
                  FROM loan_payment lp JOIN vehicle_loan l ON l.id = lp.loan_id
                 WHERE lp.voided_at IS NULL
      UNION ALL SELECT r.vehicle_id, r.read_on FROM odometer_reading r
                 WHERE NOT EXISTS (SELECT 1 FROM lease
                                    WHERE lease.id = r.lease_id AND ${RENTAL_NEVER_RAN})
      UNION ALL SELECT vehicle_id, unavailable_from FROM vehicle_unavailability
                 WHERE voided_at IS NULL
    ) entry ON entry.vehicle_id = ${vehicle.id}
    WHERE ${eq(vehicle.businessId, businessId)} AND ${inArray(vehicle.id, vehicleIds)}
    GROUP BY ${vehicle.id}
  `);
  return new Map(result.rows.map((r) => [r.vehicle_id, r.first_on]));
}

/**
 * GAP-18/UC-99: one row per money-recognition event in the window — the
 * spreadsheet is "a year of transactions", not a re-derived summary, so
 * these list rather than sum. `kind` carries the obligation kind, the
 * literal `"trip"`, or the expense `category`; the caller (domain layer)
 * gives each row its own human label. Business-wide, never per-vehicle
 * (UC-99 is one export for the year, not one per vehicle) — `registration`
 * is `null` for an overhead row (`vehicle_id IS NULL`), never a guessed one.
 */
export interface TransactionRow {
  date: string;
  vehicleId: string | null;
  registration: string | null;
  kind: string;
  direction: "in" | "out";
  amountMinor: bigint;
  /**
   * GAP-173/W-35/F-8.1: the `period_start` of the period this row actually
   * belongs to, non-null only when that differs from the one it posted into.
   *
   * This is the surface where a late fact silently misattributing itself does
   * external damage — the export is "a year of transactions for an accountant,
   * a tax filing, or a bank", so a July recovery landing in a September column
   * with nothing to say otherwise is a wrong number in someone else's filing.
   */
  belongsToPeriodStart: string | null;
}

/** The `sumVehicleEarnedForDateRange`/`sumVehicleCostsForDateRange` obligation halves, row-level and business-wide rather than summed per vehicle — one bulk query per direction (api/CLAUDE.md's bounded-CPU rule), never one per row. */
async function listObligationTransactionsForDateRange(
  db: ReadDb,
  businessId: string,
  from: string,
  to: string,
  direction: "owed_to_us" | "owed_by_us",
  kinds: readonly string[],
): Promise<TransactionRow[]> {
  const rows = await db
    .select({
      date: obligation.dueOn,
      vehicleId: obligation.vehicleId,
      registration: vehicle.registration,
      kind: obligation.kind,
      amountMinor: obligation.amountMinor,
      belongsToPeriodStart: accountingPeriod.periodStart,
    })
    .from(obligation)
    .leftJoin(vehicle, eq(vehicle.id, obligation.vehicleId))
    .leftJoin(accountingPeriod, eq(accountingPeriod.id, obligation.belongsToPeriodId))
    .where(
      and(
        eq(obligation.businessId, businessId),
        gte(obligation.dueOn, from),
        lte(obligation.dueOn, to),
        eq(obligation.direction, direction),
        inArray(obligation.kind, kinds),
        isNull(obligation.voidedAt),
      ),
    );
  return rows.map((r) => ({
    date: r.date,
    vehicleId: r.vehicleId,
    registration: r.registration,
    kind: r.kind,
    direction: direction === "owed_to_us" ? ("in" as const) : ("out" as const),
    amountMinor: r.amountMinor,
    belongsToPeriodStart: r.belongsToPeriodStart,
  }));
}

/** UC-70's own trip-income basis (INV-30: recognised by `closing_date`), row-level and business-wide. */
async function listClosedTripTransactionsForDateRange(
  db: ReadDb,
  businessId: string,
  from: string,
  to: string,
): Promise<TransactionRow[]> {
  const rows = await db
    .select({
      date: trip.closingDate,
      vehicleId: trip.vehicleId,
      registration: vehicle.registration,
      amountMinor: trip.agreedAmountMinor,
      belongsToPeriodStart: accountingPeriod.periodStart,
    })
    .from(trip)
    .innerJoin(vehicle, eq(vehicle.id, trip.vehicleId))
    .leftJoin(accountingPeriod, eq(accountingPeriod.id, trip.belongsToPeriodId))
    .where(
      and(
        eq(trip.businessId, businessId),
        eq(trip.status, "closed"),
        gte(trip.closingDate, from),
        lte(trip.closingDate, to),
      ),
    );
  return rows
    .filter((r): r is typeof r & { date: string } => r.date !== null)
    .map((r) => ({
      date: r.date,
      vehicleId: r.vehicleId,
      registration: r.registration,
      kind: "trip",
      direction: "in" as const,
      amountMinor: r.amountMinor,
      belongsToPeriodStart: r.belongsToPeriodStart,
    }));
}

/** `sumVehicleCostsForDateRange`'s own `expense` half (below-the-line `borne_by = 'us'` costs, UC-66's overheads included via a null `vehicleId`), row-level and business-wide. */
async function listCostExpenseTransactionsForDateRange(
  db: ReadDb,
  businessId: string,
  from: string,
  to: string,
): Promise<TransactionRow[]> {
  const rows = await db
    .select({
      date: expense.spentOn,
      vehicleId: expense.vehicleId,
      registration: vehicle.registration,
      category: expense.category,
      amountMinor: expense.amountMinor,
      belongsToPeriodStart: accountingPeriod.periodStart,
    })
    .from(expense)
    .leftJoin(vehicle, eq(vehicle.id, expense.vehicleId))
    .leftJoin(accountingPeriod, eq(accountingPeriod.id, expense.belongsToPeriodId))
    .where(
      and(
        eq(expense.businessId, businessId),
        gte(expense.spentOn, from),
        lte(expense.spentOn, to),
        eq(expense.borneBy, "us"),
        isNull(expense.voidedAt),
      ),
    );
  return rows.map((r) => ({
    date: r.date,
    vehicleId: r.vehicleId,
    registration: r.registration,
    kind: r.category,
    direction: "out" as const,
    amountMinor: r.amountMinor,
    belongsToPeriodStart: r.belongsToPeriodStart,
  }));
}

/**
 * GAP-175/W-11: the insurer half of an incident recovery, recognised when the
 * money actually arrives (`received_on`), never when the claim was filed —
 * a claim is money *expected* until it lands, and booking it earlier inflates
 * the month it was submitted in.
 *
 * Filtered on the money itself (`received_on IS NOT NULL AND
 * received_amount_minor > 0`) rather than on `status = 'settled'`: status is
 * the workflow's word for it, the two columns above are the fact, and a
 * partial settlement left `in_progress` has still moved real money.
 *
 * `insurance_claim` carries no `vehicle_id` (the incident owns it) and no
 * `voided_at`. What was received is corrected by re-recording it, which
 * `settleInsuranceClaim` does by overwriting the same row; a claim is voided
 * through its recovery, and `CLAIM_IS_LIVE` leaves it out (GAP-393).
 */
async function listInsuranceSettlementTransactionsForDateRange(
  db: ReadDb,
  businessId: string,
  from: string,
  to: string,
): Promise<TransactionRow[]> {
  const rows = await db
    .select({
      date: insuranceClaim.receivedOn,
      vehicleId: incident.vehicleId,
      registration: vehicle.registration,
      amountMinor: insuranceClaim.receivedAmountMinor,
    })
    .from(insuranceClaim)
    .innerJoin(incident, eq(incident.id, insuranceClaim.incidentId))
    // `incident.vehicle_id` is `NOT NULL REFERENCES vehicle(id)`, so the
    // vehicle always exists — an inner join says so, and matches
    // `listClosedTripTransactionsForDateRange`'s own. A left join would let a
    // non-overhead row carry a null `registration`, which `TransactionRow`
    // documents as meaning "overhead" — a different fact.
    .innerJoin(vehicle, eq(vehicle.id, incident.vehicleId))
    .where(
      and(
        eq(insuranceClaim.businessId, businessId),
        gte(insuranceClaim.receivedOn, from),
        lte(insuranceClaim.receivedOn, to),
        sql`${insuranceClaim.receivedAmountMinor} > 0`,
        CLAIM_IS_LIVE,
      ),
    );
  return rows
    .filter(
      // Both columns are nullable on the table (`received_amount_minor` has
      // no `NOT NULL`), so both are checked. The SQL predicate above already
      // excludes them, but a guard that asserts more than it tests is how a
      // later edit puts a null into a `bigint` field downstream.
      (r): r is typeof r & { date: string; amountMinor: bigint } =>
        r.date !== null && r.amountMinor !== null,
    )
    .map((r) => ({
      date: r.date,
      vehicleId: r.vehicleId,
      registration: r.registration,
      kind: "insurance_settlement",
      direction: "in" as const,
      amountMinor: r.amountMinor,
      // `insurance_claim` has no `belongs_to_period_id` column at all, so W-35's
      // late-fact flag has nothing to read here. Its `posted`/`received` pair is
      // a different distinction — claimed in one month, settled in another is
      // the normal case, not a late-posted fact — and must not be rendered as one.
      belongsToPeriodStart: null,
    }));
}

/**
 * GAP-175/UC-90/W-28: a loss you were handed, out of the business in the
 * month it was accepted. It never shares a bucket with a waiver (INV-14),
 * and it is deliberately *not* netted against the obligation that earned it:
 * the export is a transaction list, so the rent shows as money in and the
 * write-off as money out, which is what nets to the truth for the year.
 */
async function listWriteOffTransactionsForDateRange(
  db: ReadDb,
  businessId: string,
  from: string,
  to: string,
): Promise<TransactionRow[]> {
  const rows = await db
    .select({
      date: writeOff.writtenOffOn,
      vehicleId: writeOff.vehicleId,
      registration: vehicle.registration,
      amountMinor: writeOff.amountMinor,
      belongsToPeriodStart: accountingPeriod.periodStart,
    })
    .from(writeOff)
    .leftJoin(vehicle, eq(vehicle.id, writeOff.vehicleId))
    .leftJoin(accountingPeriod, eq(accountingPeriod.id, writeOff.belongsToPeriodId))
    .where(
      and(
        eq(writeOff.businessId, businessId),
        gte(writeOff.writtenOffOn, from),
        lte(writeOff.writtenOffOn, to),
        isNull(writeOff.voidedAt),
      ),
    );
  return rows.map((r) => ({
    date: r.date,
    vehicleId: r.vehicleId,
    registration: r.registration,
    kind: "write_off",
    direction: "out" as const,
    amountMinor: r.amountMinor,
    belongsToPeriodStart: r.belongsToPeriodStart,
  }));
}

/**
 * M-1/D1, 31 Aug 2026: the other half of net earned (`sumVehicleEarned*`'s
 * own `amount_minor - waived_minor`) — a waiver's own line, dated by
 * `occurredOn` rather than the original obligation's `due_on` (they can
 * differ: a waiver granted after the fact is dated when it was granted,
 * not retroactively). **Not** netted into the obligation row above, on
 * purpose: F-2.4's own acceptance line is "the month shows the 340 charged
 * and the 340 waived" — both facts visible, not one fact quietly reduced —
 * the same reasoning `listWriteOffTransactionsForDateRange`'s own comment
 * already gives for keeping a write-off a separate line rather than netting
 * it into the charge it reduces. `adjustment` carries no `vehicle_id` of
 * its own (only `obligation_id`, the same shape migration 0037's archive
 * guard already had to work around for this table) — resolved via the join.
 * Every other `adjustment_type` (late fee, goodwill, agreed discount,
 * rounding, extra charge) changes the obligation's own `amount_minor`
 * directly (`domain/adjustment.ts`'s own `newAmountMinor` branch), already
 * flows straight through the obligation row itself, and is deliberately
 * excluded here — a second line for it would double it.
 */
async function listWaiverTransactionsForDateRange(
  db: ReadDb,
  businessId: string,
  from: string,
  to: string,
): Promise<TransactionRow[]> {
  const rows = await db
    .select({
      date: adjustment.occurredOn,
      vehicleId: obligation.vehicleId,
      registration: vehicle.registration,
      amountMinor: adjustment.amountMinor,
      belongsToPeriodStart: accountingPeriod.periodStart,
    })
    .from(adjustment)
    .innerJoin(obligation, eq(obligation.id, adjustment.obligationId))
    .leftJoin(vehicle, eq(vehicle.id, obligation.vehicleId))
    .leftJoin(accountingPeriod, eq(accountingPeriod.id, adjustment.belongsToPeriodId))
    .where(
      and(
        eq(adjustment.businessId, businessId),
        gte(adjustment.occurredOn, from),
        lte(adjustment.occurredOn, to),
        inArray(adjustment.adjustmentType, ["waiver", "auto_waiver"]),
        isNull(adjustment.voidedAt),
      ),
    );
  return rows.map((r) => ({
    date: r.date,
    vehicleId: r.vehicleId,
    registration: r.registration,
    kind: "waiver",
    direction: "out" as const,
    amountMinor: r.amountMinor,
    belongsToPeriodStart: r.belongsToPeriodStart,
  }));
}

/**
 * GAP-18/UC-99: the whole year of transactions in one call — bulk queries
 * (never one per row), merged and left for the domain layer to sort and
 * render.
 *
 * M-1/D1: reads `EARNED_OBLIGATION_KINDS`/`COST_OBLIGATION_KINDS` — the
 * identical two lists `sumVehicleEarned*`/`sumVehicleCosts*` now read, so
 * the year's CSV and the year's report can no longer drift on which
 * obligation kinds count as which. GAP-175's own reasoning for
 * `customer_contribution` (read from the `obligation` row
 * `recordCustomerContribution` raises, never from `incident_recovery`
 * itself — that table carries no date column of its own, and its row is
 * the agreement while the obligation is the receivable; reading both would
 * bill the customer twice) lives on the shared constant's own comment now.
 */
export async function listTransactionsForDateRange(
  db: ReadDb,
  businessId: string,
  from: string,
  to: string,
): Promise<TransactionRow[]> {
  const [earned, costs, trips] = await Promise.all([
    listObligationTransactionsForDateRange(
      db,
      businessId,
      from,
      to,
      "owed_to_us",
      EARNED_OBLIGATION_KINDS,
    ),
    listObligationTransactionsForDateRange(
      db,
      businessId,
      from,
      to,
      "owed_by_us",
      COST_OBLIGATION_KINDS,
    ),
    listClosedTripTransactionsForDateRange(db, businessId, from, to),
  ]);
  const [expenses, insuranceSettlements, writeOffs, waivers] = await Promise.all([
    listCostExpenseTransactionsForDateRange(db, businessId, from, to),
    listInsuranceSettlementTransactionsForDateRange(db, businessId, from, to),
    listWriteOffTransactionsForDateRange(db, businessId, from, to),
    listWaiverTransactionsForDateRange(db, businessId, from, to),
  ]);
  return [
    ...earned,
    ...costs,
    ...trips,
    ...expenses,
    ...insuranceSettlements,
    ...writeOffs,
    ...waivers,
  ];
}

export { desc };

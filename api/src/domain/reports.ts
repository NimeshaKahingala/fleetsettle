import {
  addDays,
  divideHalfUp,
  inclusiveDays,
  splitInteger,
  type BusinessDate,
  type Minor,
} from "@fleetsettle/shared";
import type { Reader, Tx, Writer } from "../db/client.js";
import { ForbiddenCapabilityError, NotFoundError } from "../errors/app-error.js";
import { sumInstalmentsDueForBusiness } from "./vehicle-loan.js";
import {
  countAllocatedDaysForVehicle,
  countEarningDaysForVehicle,
  findFirstEntryDatesBulk,
  findOwnershipSharesAsOfBulk,
  findPartyNames,
  findPeriodBoundaries,
  listAdvancesOutstandingByDriver,
  listAgeingBuckets,
  listBankedByDestination,
  listClosedTripsForReport,
  listLateFactLinesForVehiclesBulk,
  listLostDays,
  listLostDaysByMonth,
  listLostDaysByReason,
  listOffRoadRangesForVehicle,
  listPartnerCashPositions,
  listReceivables,
  listTransactionsForDateRange,
  listUsBoughtFuelFills,
  listVehicleUnavailabilityRangesForVehicle,
  sumDepositsHeld,
  sumGoodwillGiven,
  sumOverheadsForDateRange,
  sumOverheadsForPeriod,
  sumPartnerPayoutsForBusiness,
  sumVehicleCostsForDateRangeBulk,
  sumVehicleCostsForPeriodBulk,
  sumVehicleEarnedForDateRange,
  sumVehicleEarnedForDateRangeBulk,
  sumVehicleEarnedForPeriodBulk,
  type AgeingRow,
  type GoodwillByTypeRow,
  type LateFactRow,
  type OffRoadRangeRow,
  type OwnershipShareRow,
  type ReceivableRow,
  type TransactionRow,
} from "../queries/reports.js";
import { findOpenPeriodRow } from "../queries/accounting-period.js";
import {
  findVehicleForBusiness,
  listVehiclesForBusiness,
  type VehicleRow,
} from "../queries/vehicle.js";

type ReadDb = Reader | Writer | Tx;

async function requireVehicle(
  db: ReadDb,
  businessId: string,
  vehicleId: string,
): Promise<VehicleRow> {
  const vehicle = await findVehicleForBusiness(db, businessId, vehicleId);
  if (!vehicle) throw new NotFoundError("No such vehicle in this business");
  return vehicle;
}

function resolvePartyName(
  names: Awaited<ReturnType<typeof findPartyNames>>,
  partyType: ReceivableRow["partyType"],
  partyId: string,
): string | null {
  if (partyType === "customer") return names.customers.get(partyId) ?? null;
  if (partyType === "driver") return names.drivers.get(partyId) ?? null;
  return names.partners.get(partyId) ?? null;
}

/** UC-70: everything W-40/W-41 recognise for one vehicle in one accounting period; each owner's share of the profit, effective-dated as of the period's own end (INV-16). */
export interface VehicleMonthOwnerShare {
  userId: string;
  displayName: string | null;
  shareBp: number;
  profitShareMinor: bigint;
}

/** GAP-188/F-8.1: one late line inside `earnedMinor`/`costsMinor` — never a second way of computing them, only a listing of which of those totals' own inputs belongs to an earlier period. `amountMinor` is signed (`LateFactRow`). */
export interface VehicleMonthLateFact {
  id: string;
  line: LateFactRow["line"];
  label: string;
  amountMinor: bigint;
  sign: "earned" | "cost";
  belongsToPeriodStart: string;
}

export interface VehicleMonthRow {
  vehicleId: string;
  registration: string;
  earnedMinor: bigint;
  costsMinor: bigint;
  profitMinor: bigint;
  ownerShares: VehicleMonthOwnerShare[];
  lateFacts: VehicleMonthLateFact[];
  /** GAP-251: nothing has been recorded for this vehicle yet, so the zeros above are not figures and nothing may show them as such (W-56). */
  noEntriesYet: boolean;
}

export interface VehicleMonthReport {
  period: { id: string; periodStart: string; periodEnd: string };
  vehicles: VehicleMonthRow[];
}

/**
 * GAP-145: reads one vehicle's own figure out of a bulk-query result — the
 * maps `sumVehicleEarnedForPeriodBulk` and friends return are always
 * pre-seeded with `0n` for every vehicle id in the same set being iterated
 * here, so a missing key would be a real bug, not a legitimate absence.
 * W-56's "not available" already lives inside the bulk query itself (a
 * genuine `0n` for a vehicle with no matching rows), not in this read —
 * exported for `sumAllTimeEarnedForUser` (partner.ts), which reads the
 * same shape of map.
 */
export function readBulkMinor(map: Map<string, bigint>, vehicleId: string): bigint {
  // eslint-disable-next-line no-restricted-syntax -- allow: see this function's own doc comment — every map read here is pre-seeded with 0n for every legal id
  return map.get(vehicleId) ?? 0n;
}

/**
 * GAP-145: the pure, in-memory tail of the old per-vehicle `computeOwnerShares`
 * — the split arithmetic and name lookup, now taking data the caller has
 * already fetched in bulk rather than querying for one vehicle at a time.
 * Shared by `getVehicleMonthReport` and `getVehicleYearReport`.
 */
function buildOwnerShares(
  shares: OwnershipShareRow[],
  names: Awaited<ReturnType<typeof findPartyNames>>,
  profitMinor: bigint,
): VehicleMonthOwnerShare[] {
  if (shares.length === 0) return [];
  const splitAmounts = splitInteger(
    profitMinor,
    shares.map((s) => BigInt(s.shareBp)),
  );
  return shares.map((s, i) => ({
    userId: s.userId,
    displayName: names.partners.get(s.userId) ?? null,
    shareBp: s.shareBp,
    profitShareMinor: splitAmounts[i] as bigint,
  }));
}

/**
 * GAP-251/F-9.2: which vehicles a report up to `until` lists. A vehicle whose
 * first entry is later was not in the fleet yet and is left out, so it never
 * reads as one that earned nothing (W-56). One with no entry at all is listed
 * only while the report reaches the open month, marked `noEntriesYet`,
 * because that is where someone who has just added it looks for it.
 *
 * A row that carries money is never left out, whatever its dates say: that is
 * what keeps every total and every partner's share the same with this as
 * without it.
 */
function listByFirstEntry<
  Row extends { vehicleId: string; earnedMinor: bigint; costsMinor: bigint },
>(
  rows: Row[],
  firstEntryOn: Map<string, string>,
  until: string,
  reachesOpenMonth: boolean,
): (Row & { noEntriesYet: boolean })[] {
  return rows.flatMap((row) => {
    const first = firstEntryOn.get(row.vehicleId);
    const hasMoney = row.earnedMinor !== 0n || row.costsMinor !== 0n;
    const listed = hasMoney || (first === undefined ? reachesOpenMonth : first <= until);
    return listed ? [{ ...row, noEntriesYet: first === undefined && !hasMoney }] : [];
  });
}

/**
 * UC-70: "per vehicle and combined" — the caller sums this array for the
 * combined total (the same pre-computed-lines convention `AllocationPreview`
 * already uses, UI §6), never re-derived server-side a second way.
 *
 * `allowedVehicleIds` (GAP-1/W-59/D-17): `undefined` means unrestricted —
 * every current caller but the handler below passes nothing, including
 * `sumAllTimeEarnedForUser` (partner.ts), which must keep reading every
 * vehicle for its own unrelated all-time figure. **Resolving *which* ids
 * belong here is the handler's job, never this function's** — this stays a
 * plain filter over an already-decided set, so a future caller can never
 * silently inherit a role-lookup this function was never meant to make.
 *
 * GAP-145: earned, costs and ownership shares are each fetched once for the
 * *whole* vehicle set (three grouped queries) rather than once per vehicle
 * — the direct cause of `GET /api/partner/{userId}`'s live 500, which calls
 * this once per accounting period and hit Workers Free's 50-subrequest
 * ceiling at 79 for one six-vehicle business. Party names are resolved once
 * too, over every owner across every vehicle in the set, not once per
 * vehicle. A fixed number of queries whatever the fleet size, not `3 + 5 ×
 * vehicles`.
 */
export async function getVehicleMonthReport(
  db: ReadDb,
  businessId: string,
  periodId: string,
  vehicleId: string | undefined,
  allowedVehicleIds?: readonly string[],
): Promise<VehicleMonthReport> {
  const period = await findPeriodBoundaries(db, businessId, periodId);
  if (!period) throw new NotFoundError("No such accounting period in this business");

  let vehicles: VehicleRow[];
  if (vehicleId) {
    const one = await requireVehicle(db, businessId, vehicleId);
    if (allowedVehicleIds && !allowedVehicleIds.includes(vehicleId)) {
      throw new ForbiddenCapabilityError("This vehicle is not shared with you");
    }
    vehicles = [one];
  } else {
    const all = await listVehiclesForBusiness(db, businessId);
    vehicles = allowedVehicleIds ? all.filter((v) => allowedVehicleIds.includes(v.id)) : all;
  }

  const [rows, firstEntryOn] = await Promise.all([
    figuresForMonth(db, businessId, { id: periodId, periodEnd: period.periodEnd }, vehicles),
    findFirstEntryDatesBulk(
      db,
      businessId,
      vehicles.map((v) => v.id),
    ),
  ]);

  return {
    period: { id: periodId, periodStart: period.periodStart, periodEnd: period.periodEnd },
    vehicles: listByFirstEntry(rows, firstEntryOn, period.periodEnd, period.status === "open"),
  };
}

/**
 * Every vehicle's month, for a caller that only adds up money
 * (`getPartnerSummary`). It lists vehicles the report would leave out, which
 * carry no money by definition, and so saves the first-entry query on a path
 * already close to the subrequest ceiling (GAP-145).
 */
export async function listVehicleMonthFigures(
  db: ReadDb,
  businessId: string,
  period: { id: string; periodEnd: string },
): Promise<VehicleMonthFigures[]> {
  return figuresForMonth(db, businessId, period, await listVehiclesForBusiness(db, businessId));
}

type VehicleMonthFigures = Omit<VehicleMonthRow, "noEntriesYet">;

async function figuresForMonth(
  db: ReadDb,
  businessId: string,
  period: { id: string; periodEnd: string },
  vehicles: VehicleRow[],
): Promise<VehicleMonthFigures[]> {
  const vehicleIds = vehicles.map((v) => v.id);
  const [earnedByVehicle, costsByVehicle, sharesByVehicle, lateFactsByVehicle] = await Promise.all([
    sumVehicleEarnedForPeriodBulk(db, vehicleIds, period.id),
    sumVehicleCostsForPeriodBulk(db, vehicleIds, period.id),
    findOwnershipSharesAsOfBulk(db, vehicleIds, period.periodEnd),
    listLateFactLinesForVehiclesBulk(db, vehicleIds, period.id),
  ]);

  const allOwnerUserIds = [...new Set([...sharesByVehicle.values()].flat().map((s) => s.userId))];
  const names = await findPartyNames(db, businessId, [], [], allOwnerUserIds);

  return vehicles.map((v) => {
    const earnedMinor = readBulkMinor(earnedByVehicle, v.id);
    const costsMinor = readBulkMinor(costsByVehicle, v.id);
    const profitMinor = earnedMinor - costsMinor;
    const ownerShares = buildOwnerShares(sharesByVehicle.get(v.id) ?? [], names, profitMinor);
    const lateFacts: VehicleMonthLateFact[] = (lateFactsByVehicle.get(v.id) ?? []).map(
      (line: LateFactRow) => ({
        id: line.id,
        line: line.line,
        label: labelForLateFact(line),
        amountMinor: line.amountMinor,
        sign: line.sign,
        belongsToPeriodStart: line.belongsToPeriodStart,
      }),
    );
    return {
      vehicleId: v.id,
      registration: v.registration,
      earnedMinor,
      costsMinor,
      profitMinor,
      ownerShares,
      lateFacts,
    };
  });
}

/** GAP-41/UC-66/W-32: this period's costs recorded with no vehicle — its own report-shaped total, not a client-side sum over a full expense list (which would be aggregation outside SQL on a money figure). */
export async function getOverheadsReport(
  db: ReadDb,
  businessId: string,
  periodId: string,
): Promise<{ totalMinor: bigint }> {
  const period = await findPeriodBoundaries(db, businessId, periodId);
  if (!period) throw new NotFoundError("No such accounting period in this business");

  const totalMinor = await sumOverheadsForPeriod(db, businessId, periodId);
  return { totalMinor };
}

export interface VehicleYearRow {
  vehicleId: string;
  registration: string;
  earnedMinor: bigint;
  costsMinor: bigint;
  profitMinor: bigint;
  ownerShares: VehicleMonthOwnerShare[];
  /** GAP-251 — `VehicleMonthRow`'s own field, for the window instead of the period. */
  noEntriesYet: boolean;
}

export interface VehicleYearReport {
  from: string;
  to: string;
  vehicles: VehicleYearRow[];
  overheadsMinor: bigint;
}

/**
 * GAP-18/UC-73: "as UC-70, with overheads (UC-66) stated beneath vehicle
 * profit, never spread across it" — one report, per-vehicle earned/costs/
 * profit/ownerShares over the given window plus the window's own overheads
 * total, rather than two calls the client composes (the way the Review
 * shell's month screen composes `vehicle-month` + `overheads`). A year has
 * no single accounting period for an `overheads`-style `periodId` query to
 * key on, so this carries its own date-windowed overheads figure instead.
 * `viewOwnerOnlyReports`-gated at the handler (UC-73's own "Sees: owner,
 * owner-manager" — narrower than UC-70's manager-inclusive audience), so
 * unlike `getVehicleMonthReport` this never takes a manager's restricted
 * vehicle set.
 *
 * GAP-145: `getVehicleMonthReport`'s own batching — earned, costs and
 * ownership shares each fetched once for the whole vehicle set via the same
 * bulk queries, ownership shares "as of" the window's own end (INV-16),
 * the same reading the month report already uses.
 */
export async function getVehicleYearReport(
  db: ReadDb,
  businessId: string,
  vehicleId: string | undefined,
  from: string,
  to: string,
): Promise<VehicleYearReport> {
  let vehicles: VehicleRow[];
  if (vehicleId) {
    vehicles = [await requireVehicle(db, businessId, vehicleId)];
  } else {
    vehicles = await listVehiclesForBusiness(db, businessId);
  }

  const vehicleIds = vehicles.map((v) => v.id);
  const [
    earnedByVehicle,
    costsByVehicle,
    sharesByVehicle,
    overheadsMinor,
    firstEntryOn,
    openPeriod,
  ] = await Promise.all([
    sumVehicleEarnedForDateRangeBulk(db, vehicleIds, from, to),
    sumVehicleCostsForDateRangeBulk(db, vehicleIds, from, to),
    findOwnershipSharesAsOfBulk(db, vehicleIds, to),
    sumOverheadsForDateRange(db, businessId, from, to),
    findFirstEntryDatesBulk(db, businessId, vehicleIds),
    findOpenPeriodRow(db, businessId),
  ]);

  const allOwnerUserIds = [...new Set([...sharesByVehicle.values()].flat().map((s) => s.userId))];
  const names = await findPartyNames(db, businessId, [], [], allOwnerUserIds);

  const rows = vehicles.map((v) => {
    const earnedMinor = readBulkMinor(earnedByVehicle, v.id);
    const costsMinor = readBulkMinor(costsByVehicle, v.id);
    const profitMinor = earnedMinor - costsMinor;
    const ownerShares = buildOwnerShares(sharesByVehicle.get(v.id) ?? [], names, profitMinor);
    return {
      vehicleId: v.id,
      registration: v.registration,
      earnedMinor,
      costsMinor,
      profitMinor,
      ownerShares,
    };
  });

  // The open month has to overlap the window, not merely come before its end:
  // next year's window says nothing about a vehicle with no entries today.
  const reachesOpenMonth =
    openPeriod !== undefined && openPeriod.periodStart <= to && openPeriod.periodEnd >= from;
  return {
    from,
    to,
    vehicles: listByFirstEntry(rows, firstEntryOn, to, reachesOpenMonth),
    overheadsMinor,
  };
}

/** UC-71: ranked by profit; profit-per-km is `null` (and excluded from a per-km ranking) for any trip with no distance to divide by — an odometer reading missing, or a closing one not above the opening — never ranked at zero. */
export interface RankedTripRow {
  id: string;
  vehicleId: string;
  registration: string;
  agreedAmountMinor: bigint;
  costsMinor: bigint;
  driverFeeMinor: bigint;
  profitMinor: bigint;
  distanceKm: number | null;
  profitPerKmMinor: bigint | null;
}

export async function getTripRankingReport(
  db: ReadDb,
  businessId: string,
): Promise<RankedTripRow[]> {
  const [trips, vehicles] = await Promise.all([
    listClosedTripsForReport(db, businessId),
    listVehiclesForBusiness(db, businessId),
  ]);
  const registrationByVehicle = new Map(vehicles.map((v) => [v.id, v.registration]));

  const rows = trips.map((t) => {
    const profitMinor = t.agreedAmountMinor - t.costsMinor - t.driverFeeMinor;
    // GAP-249: whole minor units per kilometre, half-up — money like every
    // other figure here, so it stays `bigint`. A distance of zero has no
    // answer, and that is "not available", never zero (W-56).
    const profitPerKmMinor =
      t.distanceKm !== null && t.distanceKm > 0
        ? divideHalfUp(profitMinor, BigInt(t.distanceKm))
        : null;
    return {
      id: t.id,
      vehicleId: t.vehicleId,
      registration: registrationByVehicle.get(t.vehicleId) ?? "",
      agreedAmountMinor: t.agreedAmountMinor,
      costsMinor: t.costsMinor,
      driverFeeMinor: t.driverFeeMinor,
      profitMinor,
      distanceKm: t.distanceKm,
      profitPerKmMinor,
    };
  });

  return rows.sort((a, b) =>
    a.profitMinor === b.profitMinor ? 0 : a.profitMinor < b.profitMinor ? 1 : -1,
  );
}

/** UC-72: only fuel *you* bought (W-20). `kmPerLitre` needs the *previous* fill's own odometer reading, so the first fill in any window — or any fill missing a reading — degrades to `null` rather than a misleading zero. */
export interface FuelEfficiencyPoint {
  spentOn: string;
  amountMinor: bigint;
  litres: number | null;
  kmPerLitre: number | null;
}

export async function getFuelEfficiencyReport(
  db: ReadDb,
  businessId: string,
  vehicleId: string,
  from: string,
  to: string,
): Promise<{ vehicleId: string; points: FuelEfficiencyPoint[] }> {
  await requireVehicle(db, businessId, vehicleId);
  const fills = await listUsBoughtFuelFills(db, businessId, vehicleId, from, to);

  const points = fills.map((fill, i): FuelEfficiencyPoint => {
    const previous = fills[i - 1];
    const kmPerLitre =
      previous !== undefined &&
      previous.readingKm !== null &&
      fill.readingKm !== null &&
      fill.litres !== null &&
      fill.litres > 0
        ? (fill.readingKm - previous.readingKm) / fill.litres
        : null;
    return {
      spentOn: fill.spentOn,
      amountMinor: fill.amountMinor,
      litres: fill.litres,
      kmPerLitre,
    };
  });

  return { vehicleId, points };
}

/** UC-74/DM §15: one row per party, resolved to a display name — `written_off` obligations are already excluded (the point of writing one off, UC-90). */
export async function getReceivablesReport(
  db: ReadDb,
  businessId: string,
): Promise<(ReceivableRow & { partyName: string | null })[]> {
  const rows = await listReceivables(db, businessId);
  const names = await findPartyNames(
    db,
    businessId,
    rows.filter((r) => r.partyType === "customer").map((r) => r.partyId),
    rows.filter((r) => r.partyType === "driver").map((r) => r.partyId),
    rows.filter((r) => r.partyType === "partner").map((r) => r.partyId),
  );
  return rows
    .map((r) => ({ ...r, partyName: resolvePartyName(names, r.partyType, r.partyId) }))
    .sort((a, b) =>
      a.outstandingMinor === b.outstandingMinor
        ? 0
        : a.outstandingMinor < b.outstandingMinor
          ? 1
          : -1,
    );
}

/** UC-78/DM §15: the UC-74 list, bucketed by age from each obligation's own `effective_due_on` — never one bucket per party's summed balance (DM §15's own stated reason). `asOfDate` is the business date, passed as a parameter (CLAUDE.md → Time). */
export async function getAgeingReport(
  db: ReadDb,
  businessId: string,
  asOfDate: string,
): Promise<(AgeingRow & { partyName: string | null })[]> {
  const rows = await listAgeingBuckets(db, businessId, asOfDate);
  const names = await findPartyNames(
    db,
    businessId,
    rows.filter((r) => r.partyType === "customer").map((r) => r.partyId),
    rows.filter((r) => r.partyType === "driver").map((r) => r.partyId),
    rows.filter((r) => r.partyType === "partner").map((r) => r.partyId),
  );
  return rows.map((r) => ({ ...r, partyName: resolvePartyName(names, r.partyType, r.partyId) }));
}

/**
 * UC-75/DM §15: what each partner holds, plus deposits held shown *beside*
 * it — never netted in (§6.13). GAP-70 adds `banked` and `driverAdvances` —
 * two of `heldMinor`'s own subtrahends (the third, `direction: 'paid'`
 * payments, has no breakdown row of its own here — a UI addition, not a
 * correctness gap, since `heldMinor` itself already nets it out), given
 * their own rows so a reader can see *where* the missing money went, not
 * only that it is missing. Kept arithmetically consistent with `heldMinor`'s
 * own simplification (queries/reports.ts's own doc comments), not a
 * corrected version of it.
 */
export async function getCashPositionReport(
  db: ReadDb,
  businessId: string,
): Promise<{
  partners: Awaited<ReturnType<typeof listPartnerCashPositions>>;
  depositsHeldMinor: bigint;
  banked: Awaited<ReturnType<typeof listBankedByDestination>>;
  driverAdvances: Awaited<ReturnType<typeof listAdvancesOutstandingByDriver>>;
}> {
  const [partners, depositsHeldMinor, banked, driverAdvances] = await Promise.all([
    listPartnerCashPositions(db, businessId),
    sumDepositsHeld(db, businessId),
    listBankedByDestination(db, businessId),
    listAdvancesOutstandingByDriver(db, businessId),
  ]);
  return { partners, depositsHeldMinor, banked, driverAdvances };
}

/**
 * GAP-186/UC-109, W-70. `cash on hand and in bank` is *not* the same total
 * `getCashPositionReport` renders — that total is every partner's own
 * `heldMinor` (`listPartnerCashPositions`: received minus paid minus banked
 * minus advanced) plus every `banked` destination, less what has already
 * left the business as a `partner_payout` (below), and `takeDriverDeposit`/
 * `takeCustomerDepositTx` (`domain/deposit.ts`) never write a `payment` row
 * — only `deposit`/`deposit_movement` ones. So a deposit still physically
 * sits in that same cash, but is invisible to the payment-based total until
 * folded back in here. **`depositsHeldMinor` is added before it is
 * subtracted** — a no-op for `distributableMinor`'s own arithmetic (deposit
 * cash a business is only holding, never its own, cancels out exactly, per
 * §6.13), but without it `cashOnHandMinor` — the figure UC-109 names "cash
 * on hand and in bank" and the screen shows on its own — would silently
 * exclude money the business is currently and literally holding. Caught by
 * this PR's own test: a payment of 50,000 plus a deposit of 8,000 must read
 * `cashOnHandMinor: 58,000`, not 50,000 — the business holds both amounts
 * whether or not either was ever a `payment` row. Loan instalments due is
 * `sumInstalmentsDueForBusiness`'s own figure — overdue plus the next one
 * falling due (Q-5).
 *
 * **NH-1/GAP-201, 30 Aug 2026**: `cashOnHandMinor` used to stop at
 * `partners' heldMinor + banked + deposits` — every payment ever received,
 * never reduced by a cent actually paid back out. A `partner_payout` (an
 * ordinary distribution, a W-52 current-account settlement, or the business
 * paying a lender on a named owner's behalf) is real cash leaving the
 * business, so `sumPartnerPayoutsForBusiness` is subtracted here, once,
 * business-wide — deliberately **not** inside `listPartnerCashPositions`'s
 * own `heldMinor`, which UC-67 states as a separate line from "Taken out"
 * and which the existing partner-summary test already locks a payout out of
 * touching. Before this fix, the figure UC-109 calls "the single most
 * expensive wrong number… because someone acts on it by moving money out of
 * the business" was unmoved by the exact action it exists to gate — an
 * owner could be shown the same "safe to take out" amount immediately after
 * taking it out.
 *
 * **Degrades to "not available", never zero (W-56)** — the single most
 * expensive wrong number here, because someone acts on it by moving money
 * out of the business. `distributableMinor` is `null` whenever any input
 * is incomplete, today only reachable through an open loan with no monthly
 * instalment figure to add a "next" one to.
 */
export async function getDistributableCashReport(
  db: Reader,
  businessId: string,
  today: BusinessDate,
): Promise<{
  cashOnHandMinor: Minor;
  depositsHeldMinor: Minor;
  loanInstalmentsDueMinor: Minor | null;
  distributableMinor: Minor | null;
}> {
  const [partners, banked, depositsHeldMinor, payoutsMinor, loanInstalmentsDueMinor] =
    await Promise.all([
      listPartnerCashPositions(db, businessId),
      listBankedByDestination(db, businessId),
      sumDepositsHeld(db, businessId),
      sumPartnerPayoutsForBusiness(db, businessId),
      sumInstalmentsDueForBusiness(db, businessId, today),
    ]);

  const cashOnHandMinor = (partners.reduce((sum, p) => sum + p.heldMinor, 0n) +
    banked.reduce((sum, b) => sum + b.heldMinor, 0n) +
    (depositsHeldMinor as Minor) -
    payoutsMinor) as Minor;

  const distributableMinor =
    loanInstalmentsDueMinor === null
      ? null
      : ((cashOnHandMinor - (depositsHeldMinor as Minor) - loanInstalmentsDueMinor) as Minor);

  return {
    cashOnHandMinor,
    depositsHeldMinor: depositsHeldMinor as Minor,
    loanInstalmentsDueMinor,
    distributableMinor,
  };
}

/**
 * UC-76/DM §15: per driver, resolved to a display name, in the three sibling
 * groupings UI §11.1 asks for — weekday (unchanged since Wave 1), month
 * (GAP-71, the primary "column per month" form) and reason (GAP-71, "a bus
 * that breaks down often" vs "a driver who takes Fridays off"). Three
 * separate arrays rather than one denser cube, per DM §15's own reasoning:
 * a driver active across six months and six reasons would otherwise explode
 * into up to 36 sparse rows to reassemble client-side. The denominator
 * shown anywhere is `ran + lost` (§1.2), never inflated by an off-pattern
 * or charter day — `byReason` alone has no `ran`/`leaseEligible`, since a
 * reason only exists for a lost day.
 */
export async function getLostDaysReport(
  db: ReadDb,
  businessId: string,
  from: string,
  to: string,
): Promise<{
  byWeekday: (Awaited<ReturnType<typeof listLostDays>>[number] & { driverName: string | null })[];
  byMonth: (Awaited<ReturnType<typeof listLostDaysByMonth>>[number] & {
    driverName: string | null;
  })[];
  byReason: (Awaited<ReturnType<typeof listLostDaysByReason>>[number] & {
    driverName: string | null;
  })[];
}> {
  const [byWeekdayRows, byMonthRows, byReasonRows] = await Promise.all([
    listLostDays(db, businessId, from, to),
    listLostDaysByMonth(db, businessId, from, to),
    listLostDaysByReason(db, businessId, from, to),
  ]);

  const driverIds = [
    ...new Set([
      ...byWeekdayRows.map((r) => r.driverId),
      ...byMonthRows.map((r) => r.driverId),
      ...byReasonRows.map((r) => r.driverId),
    ]),
  ];
  const names = await findPartyNames(db, businessId, [], driverIds);
  const nameFor = (driverId: string): string | null => names.drivers.get(driverId) ?? null;

  return {
    byWeekday: byWeekdayRows.map((r) => ({ ...r, driverName: nameFor(r.driverId) })),
    byMonth: byMonthRows.map((r) => ({ ...r, driverName: nameFor(r.driverId) })),
    byReason: byReasonRows.map((r) => ({ ...r, driverName: nameFor(r.driverId) })),
  };
}

/** UC-77: every waiver/auto-waiver/goodwill adjustment given in the window, and the same total broken down by `adjustment_type` (GAP-73) — never pooled with a write-off (W-28). */
export async function getGoodwillReport(
  db: ReadDb,
  businessId: string,
  from: string,
  to: string,
): Promise<{ totalMinor: bigint; byType: GoodwillByTypeRow[] }> {
  const byType = await sumGoodwillGiven(db, businessId, from, to);
  const totalMinor = byType.reduce((sum, r) => sum + r.totalMinor, 0n);
  return { totalMinor, byType };
}

/**
 * GAP-26: UC-79's off-road bucket now has two independent sources — an
 * incident's own `off_road_from`/`off_road_to` and a separately-logged
 * `vehicle_unavailability` outage — and nothing stops a manager recording
 * both for the same stretch (the accident that also gets tagged "in for
 * service"). Summing each range's own length would double-count that
 * overlap and overstate the bucket, the exact direction W-56 forbids, so
 * this unions the two sources' actual days instead. Bounded by the report
 * window's own length (a month, typically), never by row count.
 */
function countOffRoadDays(ranges: OffRoadRangeRow[], from: string, to: string): number {
  const days = new Set<string>();
  for (const range of ranges) {
    const clippedFrom = range.offRoadFrom > from ? range.offRoadFrom : from;
    const clippedTo = range.offRoadTo < to ? range.offRoadTo : to;
    for (let d = clippedFrom as BusinessDate; d <= clippedTo; d = addDays(d, 1)) {
      days.add(d);
    }
  }
  return days.size;
}

/**
 * UC-79: day-based figures for one vehicle in a window (W-56: always
 * computable). A day is earning if it ran on its daily lease, was on a
 * lease (arrangement 'A'), or was on a trip (arrangement 'C') —
 * non-overlapping by construction (INV-1: a vehicle cannot be double-booked).
 *
 * GAP-19: `revenuePerAvailableDayMinor` — "available" is `totalDays -
 * offRoadDays` (earning **and** idle both count; idle is exactly "what the
 * vehicle could have been earning and wasn't", UC-79's own definition), and
 * the revenue itself is `sumVehicleEarnedForDateRange`, never prorated
 * (W-25). `null`, not a guessed `0n`, when there are no available days at
 * all to divide by (the whole window off the road) — W-56's degrade rule
 * applies to a ratio exactly as it does to a missing reading.
 */
export async function getUtilisationReport(
  db: ReadDb,
  businessId: string,
  vehicleId: string,
  from: string,
  to: string,
): Promise<{
  vehicleId: string;
  from: string;
  to: string;
  earningDays: number;
  idleDays: number;
  offRoadDays: number;
  totalDays: number;
  revenuePerAvailableDayMinor: bigint | null;
}> {
  await requireVehicle(db, businessId, vehicleId);

  const [
    { ranDays },
    leaseDays,
    tripDays,
    incidentOffRoadRanges,
    unavailabilityRanges,
    earnedMinor,
  ] = await Promise.all([
    countEarningDaysForVehicle(db, businessId, vehicleId, from, to),
    countAllocatedDaysForVehicle(db, businessId, vehicleId, "A", from, to),
    countAllocatedDaysForVehicle(db, businessId, vehicleId, "C", from, to),
    listOffRoadRangesForVehicle(db, businessId, vehicleId, from, to),
    listVehicleUnavailabilityRangesForVehicle(db, businessId, vehicleId, from, to),
    sumVehicleEarnedForDateRange(db, vehicleId, from, to),
  ]);

  const offRoadDays = countOffRoadDays(
    [...incidentOffRoadRanges, ...unavailabilityRanges],
    from,
    to,
  );

  const totalDays = inclusiveDays(from as BusinessDate, to as BusinessDate);
  const earningDays = ranDays + leaseDays + tripDays;
  const idleDays = Math.max(0, totalDays - earningDays - offRoadDays);
  const availableDays = totalDays - offRoadDays;
  // GAP-198: half-up, not a truncating `/` — Rs 33,000 / 90 must read
  // Rs 366.67, not Rs 366.66.
  const revenuePerAvailableDayMinor =
    availableDays > 0 ? divideHalfUp(earnedMinor, BigInt(availableDays)) : null;

  return {
    vehicleId,
    from,
    to,
    earningDays,
    idleDays,
    offRoadDays,
    totalDays,
    revenuePerAvailableDayMinor,
  };
}

/** `TransactionRow.kind` is an obligation kind, the literal `"trip"`, or an `expense.category` — CLAUDE.md's reserved vocabulary where one exists, Title Case otherwise, never the raw snake_case token an accountant would have to decode. */
const TRANSACTION_KIND_LABEL: Record<string, string> = {
  rent: "Rent",
  daily_amount: "Daily lease amount",
  mileage_excess: "Mileage excess",
  driver_fee: "Driver fee",
  management_fee: "Management fee",
  trip: "Trip income",
  // GAP-175. "Customer contribution" matches the client's own
  // `obligationStatusLabel.ts` label for the same obligation kind, so the
  // export and the screen name one fact identically.
  customer_contribution: "Customer contribution",
  insurance_settlement: "Insurance settlement",
  write_off: "Write-off",
  waiver: "Waiver",
};

function labelForTransactionKind(kind: string): string {
  return (
    TRANSACTION_KIND_LABEL[kind] ??
    kind.replace(/_/g, " ").replace(/^./, (c: string) => c.toUpperCase())
  );
}

/** GAP-250: a waiver line names the charge it reduces — a vehicle can have two late charges and one waiver. */
function labelForLateFact(row: LateFactRow): string {
  const label = labelForTransactionKind(row.kind);
  return row.line === "waiver" ? `${labelForTransactionKind("waiver")} · ${label}` : label;
}

/**
 * RFC 4180: a field containing a comma, quote or newline is wrapped in
 * quotes, with any quote doubled. **Also guards CWE-1236 (CSV formula
 * injection)**: `registration` is free user text (`vehicle.registration`,
 * `z.string().trim().min(1).max(50)`, no character restriction), so a
 * vehicle named e.g. `=HYPERLINK(...)` would otherwise write a live formula
 * into the export — Excel/Sheets executes a cell starting `=`, `+`, `-`,
 * `@`, a tab or a CR as one. A leading single quote neutralises it (read as
 * literal text) without changing the value RFC 4180 quoting would produce.
 */
function csvField(value: string): string {
  const guarded = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
}

/** Plain decimal Rs, never `format()`'s comma-grouped display string — this is data for a spreadsheet import, not a screen for a person to read, and a thousands separator is one more character a CSV parser has to strip back out. */
function csvAmount(v: bigint): string {
  const negative = v < 0n;
  const abs = negative ? -v : v;
  const major = abs / 100n;
  const cents = abs % 100n;
  return `${negative ? "-" : ""}${major.toString()}.${cents.toString().padStart(2, "0")}`;
}

/**
 * GAP-173/W-35/F-8.1: "Belongs to" is last so the four columns every existing
 * consumer already parses keep their positions — a spreadsheet or import
 * script built against the previous shape still reads Date…Amount unchanged.
 * Blank on every ordinary row, which is most of them.
 *
 * Carries the period's start date, not a rendered "July 2026" — the same
 * reasoning `csvAmount` states just above: this is data for a spreadsheet
 * import, not a screen for a person to read, so it stays sortable and
 * parseable and matches the `Date` column's own format. The client renders
 * the month name (`formatPeriodLabel`); the export does not.
 */
const TRANSACTIONS_CSV_HEADER = [
  "Date",
  "Vehicle",
  "Type",
  "Direction",
  "Amount (Rs)",
  "Belongs to",
];

function transactionRowToCsvLine(row: TransactionRow): string {
  return [
    row.date,
    row.registration ?? "",
    labelForTransactionKind(row.kind),
    row.direction === "in" ? "In" : "Out",
    csvAmount(row.amountMinor),
    row.belongsToPeriodStart ?? "",
  ]
    .map(csvField)
    .join(",");
}

/**
 * GAP-18/UC-99: "a year of transactions to CSV" — every row
 * `listTransactionsForDateRange` returns, oldest first, `\r\n` line endings
 * (the convention most spreadsheet importers expect). `viewOwnerOnlyReports`-
 * gated at the handler, same as `getVehicleYearReport` — UC-99's own actor is
 * "Owner", and the capability's own comment already named this pair.
 */
export async function getTransactionsCsv(
  db: ReadDb,
  businessId: string,
  from: string,
  to: string,
): Promise<string> {
  const rows = await listTransactionsForDateRange(db, businessId, from, to);
  rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const lines = [TRANSACTIONS_CSV_HEADER.map(csvField).join(",")];
  for (const row of rows) lines.push(transactionRowToCsvLine(row));
  return lines.join("\r\n") + "\r\n";
}

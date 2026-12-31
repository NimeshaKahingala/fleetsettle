import { addDays, newId, splitInteger, type BusinessDate, type Minor } from "@fleetsettle/shared";
import type { Reader, Writer } from "../db/client.js";
import {
  isExclusionViolation,
  isPeriodClosedViolation,
  isSharesNotFullViolation,
  isUniqueViolation,
} from "../db/pg-error.js";
import {
  BankingEventAlreadyVoidedError,
  CapitalContributionAlreadyVoidedError,
  ManagementAgreementOverlapsError,
  NotFoundError,
  OwnershipSharesInvalidError,
  OwnershipSharesOverlapError,
  PartnerPayoutAlreadyVoidedError,
  PeriodClosedError,
  ReplacesTargetAlreadyReplacedError,
  ReplacesTargetNotVoidedError,
  ValidationError,
  VoidBlockedError,
} from "../errors/app-error.js";
import {
  findOpenPeriodRow,
  listAccountingPeriodsForBusiness,
  resolvePeriodLinkage,
} from "../queries/accounting-period.js";
import { sumOutOfPocketExpensesForUser } from "../queries/expense.js";
import {
  closeOpenOwnershipShares,
  findBankingEventByRequestKey,
  findBankingEventForBusiness,
  findCapitalContributionByRequestKey,
  findCapitalContributionForBusiness,
  findOpenOwnershipShareEffectiveFroms,
  findPartnerPayoutByRequestKey,
  findPartnerPayoutForBusiness,
  insertBankingEvent,
  insertCapitalContribution,
  insertManagementFeeAgreement,
  insertOwnershipShares,
  insertPartnerPayout,
  revokeManagementFeeAgreement,
  sumCapitalContributionsForUser,
  sumManagementFeeObligationForPeriod,
  sumManagementFeeObligationsForPeriodsBulk,
  sumPartnerPayoutsForUser,
  voidBankingEventRow,
  voidCapitalContributionRow,
  voidPartnerPayoutRow,
  type OwnershipShareRow,
} from "../queries/partner.js";
import {
  listOwnershipShareHistoryForVehicles,
  listPartnerCashPositions,
  sumVehicleCostsForPeriodsBulk,
  sumVehicleEarnedForPeriodsBulk,
} from "../queries/reports.js";
import { listVehiclesForBusiness } from "../queries/vehicle.js";
import { findLiveLoanPaymentByPartnerPayoutId } from "../queries/vehicle-loan.js";
import { listVehicleMonthFigures, readBulkMinor } from "./reports.js";
import { assertSameEntry, noChecks, saveOnce } from "./request-key.js";

export interface SetOwnershipSharesInput {
  vehicleId: string;
  effectiveFrom: BusinessDate;
  shares: Array<{ userId: string; shareBp: number }>;
}

/**
 * F-1.3/UC-02, one bulk insert (IG §2): every owner's share for one
 * effective date. `assert_shares_total()` is a *deferred* constraint
 * trigger (migration 0001) — it fires at the end of this implicit
 * transaction, once all rows exist, which is exactly why a 60/40 split can
 * land as one legal multi-row change instead of rejecting the first row for
 * summing to less than 100% on its own.
 *
 * GAP-206/NM-1: a re-split closes every currently-open share for this
 * vehicle first — the `changeDailyLeaseRate`/`changeVehicleArrangement`
 * shape, which every other date-ranged table in this schema already uses.
 * Before this, INV-16's own worked example ("last year's split changes when
 * someone buys in") reached the generic handler as a raw 500: a continuing
 * owner's new row shares `(vehicle_id, user_id)` with their own still-open
 * old row, and `ownership_share_vehicle_id_user_id_daterange_excl`
 * (`[effective_from, ∞)` against `[effective_from, ∞)`) always overlaps.
 * `effectiveFrom` must land strictly after whatever was open — closing at a
 * date *before* the open row's own start would write an inverted range
 * (`effective_to < effective_from`) that the exclusion constraint has no
 * opinion on, so it is checked here rather than left to fail silently.
 */
export async function setOwnershipShares(
  writer: Writer,
  input: SetOwnershipSharesInput,
): Promise<OwnershipShareRow[]> {
  const rows = input.shares.map((share) => ({
    id: newId(),
    vehicleId: input.vehicleId,
    userId: share.userId,
    shareBp: share.shareBp,
    effectiveFrom: input.effectiveFrom,
  }));

  try {
    // withActor (db/client.ts) only attributes writes inside a real
    // transaction — wrapped here for that reason as much as for the
    // deferred constraint trigger, which already needed one implicitly.
    await writer.transaction(async (tx) => {
      // GAP-206/NM-1, review 31 Aug 2026: `FOR UPDATE` on the open rows.
      // `closeOpenOwnershipShares` below updates "whatever is currently
      // open", so the set this check validates against and the set that
      // UPDATE touches must be the same one. Unlocked, a concurrent re-split
      // can insert a *later* split between the two, and this UPDATE then
      // sets `effective_to` to a date before that row's own `effective_from`
      // — an inverted daterange, which Postgres rejects as a raw 500 rather
      // than the 400/409 this function is careful to map everything else to.
      //
      // A first-ever split locks nothing here (there are no open rows to
      // lock), which is fine: two concurrent first splits are caught by the
      // `ownership_share_vehicle_id_user_id_daterange_excl` exclusion
      // constraint when they name the same owner, and by the deferred
      // `assert_shares_total` trigger when they name different ones — both
      // already mapped below. The inverted-range case is the one that needed
      // serialising, and it can only arise when open rows exist.
      const openFroms = await findOpenOwnershipShareEffectiveFroms(tx, input.vehicleId, true);
      const latestOpenFrom = openFroms.reduce((max, from) => (from > max ? from : max), "");
      if (openFroms.length > 0 && input.effectiveFrom <= latestOpenFrom) {
        throw new ValidationError("effectiveFrom must be after the current split's own start date");
      }
      await closeOpenOwnershipShares(tx, input.vehicleId, addDays(input.effectiveFrom, -1));
      await insertOwnershipShares(tx, rows);
    });
  } catch (err) {
    if (isSharesNotFullViolation(err)) throw new OwnershipSharesInvalidError();
    if (isExclusionViolation(err, "ownership_share_vehicle_id_user_id_daterange_excl")) {
      throw new OwnershipSharesOverlapError();
    }
    throw err;
  }

  return rows.map((row) => ({ ...row, effectiveTo: null }));
}

export interface RecordCapitalContributionInput {
  businessId: string;
  vehicleId?: string;
  userId: string;
  amountMinor: Minor;
  contributedOn: BusinessDate;
  note?: string;
  replacesId?: string;
  /** GAP-279: a repeat with the same key returns the first contribution (migration 0049). */
  requestKey?: string;
}

export interface RecordedCapitalContribution {
  contributionId: string;
}

/**
 * F-1.3/UC-02/W-52: what he paid — the gap against what he owns
 * (`ownership_share`) is read elsewhere (P11), never resolved here.
 *
 * GAP-60/D-16: `replacesId`, when set, is F-8.5's "replace" half — see
 * `createExpense`'s own comment for the full shape (target must belong to
 * this business and already be voided; the partial unique index, migration
 * 0025, is the constraint stopping a second reply at the same voided row).
 */
export async function recordCapitalContribution(
  writer: Writer,
  input: RecordCapitalContributionInput,
  checks = noChecks,
): Promise<RecordedCapitalContribution> {
  return saveOnce(
    input.requestKey,
    (requestKey) => findRecordedContribution(writer, input, requestKey),
    async () => {
      await checks();
      return insertNewContribution(writer, input);
    },
  );
}

/** GAP-279: what the first request recorded, for a repeat of it. */
async function findRecordedContribution(
  writer: Writer,
  input: RecordCapitalContributionInput,
  requestKey: string,
): Promise<RecordedCapitalContribution | undefined> {
  const saved = await findCapitalContributionByRequestKey(writer, input.businessId, requestKey);
  if (!saved) return undefined;
  assertSameEntry(saved, {
    vehicleId: input.vehicleId,
    userId: input.userId,
    amountMinor: input.amountMinor,
    contributedOn: input.contributedOn,
    note: input.note,
    replacesId: input.replacesId,
  });
  return { contributionId: saved.id };
}

async function insertNewContribution(
  writer: Writer,
  input: RecordCapitalContributionInput,
): Promise<RecordedCapitalContribution> {
  const contributionId = newId();
  try {
    // See setOwnershipShares's own comment — withActor only attributes
    // writes inside a real transaction.
    // GAP-178/B5: read inside the transaction that acts on it. Resolved
    // before it, the period can close between the check and the insert and
    // the row lands stamped with a month that is now settled.
    await writer.transaction(async (tx) => {
      const linkage = await resolvePeriodLinkage(tx, input.businessId, input.contributedOn);
      if (!linkage)
        throw new PeriodClosedError("No accounting period covers this business date yet");

      if (input.replacesId !== undefined) {
        const target = await findCapitalContributionForBusiness(
          tx,
          input.businessId,
          input.replacesId,
        );
        if (!target) throw new NotFoundError("No such capital contribution in this business");
        if (target.voidedAt === null) throw new ReplacesTargetNotVoidedError();
      }

      await insertCapitalContribution(tx, {
        id: contributionId,
        businessId: input.businessId,
        ...(input.vehicleId !== undefined ? { vehicleId: input.vehicleId } : {}),
        userId: input.userId,
        amountMinor: input.amountMinor,
        contributedOn: input.contributedOn,
        ...(input.note !== undefined ? { note: input.note } : {}),
        postedPeriodId: linkage.postedPeriodId,
        ...(linkage.belongsToPeriodId !== null
          ? { belongsToPeriodId: linkage.belongsToPeriodId }
          : {}),
        ...(input.replacesId !== undefined ? { replacesId: input.replacesId } : {}),
        ...(input.requestKey !== undefined ? { requestKey: input.requestKey } : {}),
      });
    });
  } catch (err) {
    if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
    if (isUniqueViolation(err, "capital_contribution_replaces_id_key")) {
      throw new ReplacesTargetAlreadyReplacedError();
    }
    throw err;
  }

  return { contributionId };
}

export interface VoidCapitalContributionInput {
  businessId: string;
  contributionId: string;
  reason: string;
  userId: string;
}

/** GAP-12/A9b/F-8.5/UC-96/W-50: the `voidExpense` shape — existence check → already-voided check → transaction (`withActor` only attributes inside a real one) → catch the period trigger. No child rows to unwind. */
export async function voidCapitalContribution(
  writer: Writer,
  input: VoidCapitalContributionInput,
): Promise<{ voidedAt: string }> {
  const existing = await findCapitalContributionForBusiness(
    writer,
    input.businessId,
    input.contributionId,
  );
  if (!existing) throw new NotFoundError("No such capital contribution in this business");
  if (existing.voidedAt !== null) throw new CapitalContributionAlreadyVoidedError();

  try {
    // `voidCapitalContributionRow`'s WHERE guards `voided_at IS NULL`, so a
    // losing race against a concurrent void returns undefined here rather
    // than clobbering the winner's own reason/actor (the same shape
    // `archiveDriverRow`/`archiveCustomerRow` already use).
    const voided = await writer.transaction((tx) =>
      voidCapitalContributionRow(tx, input.contributionId, {
        voidedReason: input.reason,
        voidedBy: input.userId,
      }),
    );
    if (!voided) throw new CapitalContributionAlreadyVoidedError();
    return voided;
  } catch (err) {
    if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
    throw err;
  }
}

export interface GrantManagementInput {
  vehicleId: string;
  managerUserId: string;
  monthlyFeeMinor?: Minor;
  effectiveFrom: BusinessDate;
}

export interface GrantedManagement {
  agreementId: string;
}

/** F-1.4/UC-03: sharing a vehicle with a manager, with an optional monthly fee — INV: no two agreements for the same vehicle and manager over overlapping dates (the EXCLUDE constraint, not a pre-check). */
export async function grantManagement(
  writer: Writer,
  input: GrantManagementInput,
): Promise<GrantedManagement> {
  const agreementId = newId();
  try {
    // See setOwnershipShares's own comment.
    await writer.transaction((tx) =>
      insertManagementFeeAgreement(tx, {
        id: agreementId,
        vehicleId: input.vehicleId,
        managerUserId: input.managerUserId,
        // eslint-disable-next-line no-restricted-syntax -- allow: a genuine zero fee ("manage it for me, no charge") is the fact, not a stand-in for a missing one
        monthlyAmountMinor: input.monthlyFeeMinor ?? 0n,
        effectiveFrom: input.effectiveFrom,
      }),
    );
  } catch (err) {
    if (
      isExclusionViolation(err, "management_fee_agreement_vehicle_id_manager_user_id_datera_excl")
    ) {
      throw new ManagementAgreementOverlapsError();
    }
    throw err;
  }

  return { agreementId };
}

/** F-1.4's "Revoke — access ends, everything they entered stays": sets `effective_to`, never deletes the row. */
export async function revokeManagement(
  writer: Writer,
  agreementId: string,
  effectiveTo: BusinessDate,
): Promise<void> {
  // See setOwnershipShares's own comment.
  await writer.transaction((tx) => revokeManagementFeeAgreement(tx, agreementId, effectiveTo));
}

export interface RecordBankingEventInput {
  businessId: string;
  fromUserId: string;
  amountRecordedMinor: Minor;
  amountCountedMinor: Minor;
  bankedOn: BusinessDate;
  destination: string;
  reference?: string;
  discrepancyBearer?: "absorbed" | "unattributed";
  createdBy: string;
  replacesId?: string;
  /** GAP-274: a repeat with the same key returns the first banking event (migration 0043). */
  requestKey?: string;
}

export interface RecordedBankingEvent {
  bankingEventId: string;
  discrepancyMinor: Minor;
  voidedAt: string | null;
}

/** GAP-274: what the first request recorded, for a repeat of it. */
async function findRecordedBankingEvent(
  writer: Writer,
  input: RecordBankingEventInput,
  requestKey: string,
): Promise<RecordedBankingEvent | undefined> {
  const saved = await findBankingEventByRequestKey(writer, input.businessId, requestKey);
  if (!saved) return undefined;
  assertSameEntry(saved, {
    fromUserId: input.fromUserId,
    amountRecordedMinor: input.amountRecordedMinor,
    amountCountedMinor: input.amountCountedMinor,
    bankedOn: input.bankedOn,
    destination: input.destination,
    reference: input.reference,
    discrepancyBearer: input.discrepancyBearer,
    replacesId: input.replacesId,
  });
  return {
    bankingEventId: saved.id,
    discrepancyMinor: saved.discrepancyMinor as Minor,
    voidedAt: saved.voidedAt,
  };
}

/**
 * F-7.4/UC-65/INV-23: the same money in a different place — never income, an
 * expense, or a payout. `discrepancy_minor` is a generated column (DB,
 * migration 0001); computed here too only to shape the response without a
 * second round trip, never written.
 *
 * GAP-60/D-16: `replacesId` — see `recordCapitalContribution`'s own comment
 * for the shape.
 */
export async function recordBankingEvent(
  writer: Writer,
  input: RecordBankingEventInput,
): Promise<RecordedBankingEvent> {
  return saveOnce(
    input.requestKey,
    (requestKey) => findRecordedBankingEvent(writer, input, requestKey),
    () => insertNewBankingEvent(writer, input),
  );
}

async function insertNewBankingEvent(
  writer: Writer,
  input: RecordBankingEventInput,
): Promise<RecordedBankingEvent> {
  const bankingEventId = newId();
  try {
    // See setOwnershipShares's own comment.
    // GAP-178/B5: read inside the transaction that acts on it. Resolved
    // before it, the period can close between the check and the insert and
    // the row lands stamped with a month that is now settled.
    await writer.transaction(async (tx) => {
      const linkage = await resolvePeriodLinkage(tx, input.businessId, input.bankedOn);
      if (!linkage)
        throw new PeriodClosedError("No accounting period covers this business date yet");

      if (input.replacesId !== undefined) {
        const target = await findBankingEventForBusiness(tx, input.businessId, input.replacesId);
        if (!target) throw new NotFoundError("No such banking event in this business");
        if (target.voidedAt === null) throw new ReplacesTargetNotVoidedError();
      }

      await insertBankingEvent(tx, {
        id: bankingEventId,
        businessId: input.businessId,
        fromUserId: input.fromUserId,
        amountRecordedMinor: input.amountRecordedMinor,
        amountCountedMinor: input.amountCountedMinor,
        bankedOn: input.bankedOn,
        destination: input.destination,
        ...(input.reference !== undefined ? { reference: input.reference } : {}),
        ...(input.discrepancyBearer !== undefined
          ? { discrepancyBearer: input.discrepancyBearer }
          : {}),
        postedPeriodId: linkage.postedPeriodId,
        ...(linkage.belongsToPeriodId !== null
          ? { belongsToPeriodId: linkage.belongsToPeriodId }
          : {}),
        createdBy: input.createdBy,
        ...(input.replacesId !== undefined ? { replacesId: input.replacesId } : {}),
        ...(input.requestKey !== undefined ? { requestKey: input.requestKey } : {}),
      });
    });
  } catch (err) {
    if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
    if (isUniqueViolation(err, "banking_event_replaces_id_key")) {
      throw new ReplacesTargetAlreadyReplacedError();
    }
    throw err;
  }

  return {
    bankingEventId,
    discrepancyMinor: (input.amountRecordedMinor - input.amountCountedMinor) as Minor,
    voidedAt: null,
  };
}

export interface VoidBankingEventInput {
  businessId: string;
  bankingEventId: string;
  reason: string;
  userId: string;
}

/** GAP-12/A9b/F-8.5/UC-96/W-50: the `voidExpense` shape. No child rows to unwind — INV-23's unattributable shortfall lives on this row directly. */
export async function voidBankingEvent(
  writer: Writer,
  input: VoidBankingEventInput,
): Promise<{ voidedAt: string }> {
  const existing = await findBankingEventForBusiness(
    writer,
    input.businessId,
    input.bankingEventId,
  );
  if (!existing) throw new NotFoundError("No such banking event in this business");
  if (existing.voidedAt !== null) throw new BankingEventAlreadyVoidedError();

  try {
    // See voidCapitalContribution's own comment: the WHERE guard makes a
    // losing race return undefined instead of a clobbered row.
    const voided = await writer.transaction((tx) =>
      voidBankingEventRow(tx, input.bankingEventId, {
        voidedReason: input.reason,
        voidedBy: input.userId,
      }),
    );
    if (!voided) throw new BankingEventAlreadyVoidedError();
    return voided;
  } catch (err) {
    if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
    throw err;
  }
}

export interface RecordPartnerPayoutInput {
  businessId: string;
  userId: string;
  amountMinor: Minor;
  kind: "payout" | "partner_settlement";
  occurredOn: BusinessDate;
  replacesId?: string;
  /** GAP-279: a repeat with the same key returns the first payout (migration 0049). */
  requestKey?: string;
}

export interface RecordedPartnerPayout {
  payoutId: string;
}

/**
 * F-7.2/UC-63: never a cost of the vehicle — a payout, or a settlement
 * between partners that moves the current account, not the P&L.
 *
 * GAP-60/D-16: `replacesId` — see `recordCapitalContribution`'s own comment
 * for the shape.
 */
export async function recordPartnerPayout(
  writer: Writer,
  input: RecordPartnerPayoutInput,
  checks = noChecks,
): Promise<RecordedPartnerPayout> {
  return saveOnce(
    input.requestKey,
    (requestKey) => findRecordedPayout(writer, input, requestKey),
    async () => {
      await checks();
      return insertNewPayout(writer, input);
    },
  );
}

/** GAP-279: what the first request recorded, for a repeat of it. */
async function findRecordedPayout(
  writer: Writer,
  input: RecordPartnerPayoutInput,
  requestKey: string,
): Promise<RecordedPartnerPayout | undefined> {
  const saved = await findPartnerPayoutByRequestKey(writer, input.businessId, requestKey);
  if (!saved) return undefined;
  assertSameEntry(saved, {
    userId: input.userId,
    amountMinor: input.amountMinor,
    kind: input.kind,
    occurredOn: input.occurredOn,
    replacesId: input.replacesId,
  });
  return { payoutId: saved.id };
}

async function insertNewPayout(
  writer: Writer,
  input: RecordPartnerPayoutInput,
): Promise<RecordedPartnerPayout> {
  const payoutId = newId();
  try {
    // See setOwnershipShares's own comment.
    // GAP-178/B5: read inside the transaction that acts on it. Resolved
    // before it, the period can close between the check and the insert and
    // the row lands stamped with a month that is now settled.
    await writer.transaction(async (tx) => {
      const linkage = await resolvePeriodLinkage(tx, input.businessId, input.occurredOn);
      if (!linkage)
        throw new PeriodClosedError("No accounting period covers this business date yet");

      if (input.replacesId !== undefined) {
        const target = await findPartnerPayoutForBusiness(tx, input.businessId, input.replacesId);
        if (!target) throw new NotFoundError("No such payout in this business");
        if (target.voidedAt === null) throw new ReplacesTargetNotVoidedError();
      }

      await insertPartnerPayout(tx, {
        id: payoutId,
        businessId: input.businessId,
        userId: input.userId,
        amountMinor: input.amountMinor,
        kind: input.kind,
        occurredOn: input.occurredOn,
        postedPeriodId: linkage.postedPeriodId,
        ...(linkage.belongsToPeriodId !== null
          ? { belongsToPeriodId: linkage.belongsToPeriodId }
          : {}),
        ...(input.replacesId !== undefined ? { replacesId: input.replacesId } : {}),
        ...(input.requestKey !== undefined ? { requestKey: input.requestKey } : {}),
      });
    });
  } catch (err) {
    if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
    if (isUniqueViolation(err, "partner_payout_replaces_id_key")) {
      throw new ReplacesTargetAlreadyReplacedError();
    }
    throw err;
  }

  return { payoutId };
}

export interface VoidPartnerPayoutInput {
  businessId: string;
  payoutId: string;
  reason: string;
  userId: string;
}

/** GAP-12/A9b/F-8.5/UC-96/W-50: the `voidExpense` shape. No child rows to unwind — a payout or partner settlement is a standalone fact about cash that moved. */
export async function voidPartnerPayout(
  writer: Writer,
  input: VoidPartnerPayoutInput,
): Promise<{ voidedAt: string }> {
  const existing = await findPartnerPayoutForBusiness(writer, input.businessId, input.payoutId);
  if (!existing) throw new NotFoundError("No such payout in this business");
  if (existing.voidedAt !== null) throw new PartnerPayoutAlreadyVoidedError();
  // GAP-238 review #9: the same guard `voidExpense` carries for a loan's
  // interest expense (`assertExpenseNotFinanceLinked`). A `loan_on_behalf`
  // payout is half of a loan payment made in an owner's name; voiding it
  // here alone would reverse his "taken out" while the loan payment — and
  // the lower remaining-to-pay it produced — stayed live. Checked on a
  // Reader for the same reason that guard is: a loan payment's payout link
  // is set once, at its own creation, so there is no race to win.
  const linkedLoanPayment = await findLiveLoanPaymentByPartnerPayoutId(
    writer,
    input.businessId,
    input.payoutId,
  );
  if (linkedLoanPayment) {
    throw new VoidBlockedError(
      "Cannot void here — this is a vehicle loan payment made in this owner's name. " +
        "Void the loan payment on the vehicle instead.",
      [{ kind: "loan_payment", id: linkedLoanPayment.id }],
    );
  }

  try {
    // See voidCapitalContribution's own comment: the WHERE guard makes a
    // losing race return undefined instead of a clobbered row.
    const voided = await writer.transaction((tx) =>
      voidPartnerPayoutRow(tx, input.payoutId, {
        voidedReason: input.reason,
        voidedBy: input.userId,
      }),
    );
    if (!voided) throw new PartnerPayoutAlreadyVoidedError();
    return voided;
  } catch (err) {
    if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
    throw err;
  }
}

export interface PartnerSummary {
  userId: string;
  displayName: string | null;
  period: { id: string; periodStart: string; periodEnd: string };
  putIn: { contributionsMinor: Minor; outOfPocketMinor: Minor };
  takenOut: { payoutsMinor: Minor; settlementsMinor: Minor };
  earned: { profitShareMinor: Minor; managementFeeMinor: Minor };
  holdingMinor: Minor;
  balanceMinor: Minor;
}

/** One user's profit share out of the month's vehicle figures — shared by the open-period `earned` figure and GAP-74's all-time loop below, so the two can never disagree about how a share is read off the report. */
function sumProfitShareForUser(
  vehicleMonth: Awaited<ReturnType<typeof listVehicleMonthFigures>>,
  userId: string,
): bigint {
  return vehicleMonth.reduce((sum, v) => {
    const share = v.ownerShares.find((s) => s.userId === userId);
    // eslint-disable-next-line no-restricted-syntax -- allow: no ownership_share row for this user on this vehicle is a real 0% share of it, not a missing figure (W-56 governs an unknown, not an absent one)
    return sum + (share?.profitShareMinor ?? 0n);
  }, 0n);
}

/**
 * GAP-74: profit share is a period fact, not a standing balance — no row
 * anywhere holds what a closed period already settled, so an all-time
 * figure means replaying every period this business has ever had. **Not**
 * the eventual shape — a snapshot taken at period close, so a closed
 * period's share becomes a settled fact recomputation cannot move
 * (INV-16's own instinct) — that needs a migration and a backfill and is
 * deliberately not this.
 *
 * GAP-145: originally shipped as a bounded loop calling `getVehicleMonthReport`
 * once per accounting period — `O(vehicles × periods)` round trips on the
 * exact endpoint that later hit Workers Free's 50-subrequest ceiling (`GET
 * /api/partner/{userId}`, 79 subrequests for one six-vehicle business, one
 * open period). Replaced with five flat queries regardless of how many
 * periods or vehicles this business has ever had: every vehicle, every
 * period's own earned/costs (grouped by vehicle *and* period in one round
 * trip each), the full ownership-share history, and every `management_fee`
 * obligation this manager has ever been posted, grouped by period. INV-16's
 * effective-dating — which shares applied as of a given period's own end —
 * is then evaluated per period in memory, the same replay the original loop
 * did, just without a round trip per period to do it. The management fee
 * figure needs no such replay (M-4): each period's own posted obligation
 * already says exactly what was charged, so it is a lookup, not a filter.
 */
async function sumAllTimeEarnedForUser(
  db: Reader,
  businessId: string,
  userId: string,
): Promise<bigint> {
  const periods = await listAccountingPeriodsForBusiness(db, businessId);
  if (periods.length === 0) return 0n;

  const vehicles = await listVehiclesForBusiness(db, businessId);
  const vehicleIds = vehicles.map((v) => v.id);
  const periodIds = periods.map((p) => p.id);

  const [earnedByPeriod, costsByPeriod, sharesByVehicle, feeByPeriod] = await Promise.all([
    sumVehicleEarnedForPeriodsBulk(db, vehicleIds, periodIds),
    sumVehicleCostsForPeriodsBulk(db, vehicleIds, periodIds),
    listOwnershipShareHistoryForVehicles(db, vehicleIds),
    sumManagementFeeObligationsForPeriodsBulk(db, businessId, userId, periodIds),
  ]);

  let total = 0n;
  for (const period of periods) {
    const earnedByVehicle = earnedByPeriod.get(period.id) ?? new Map<string, bigint>();
    const costsByVehicle = costsByPeriod.get(period.id) ?? new Map<string, bigint>();

    for (const vehicleId of vehicleIds) {
      const profitMinor =
        readBulkMinor(earnedByVehicle, vehicleId) - readBulkMinor(costsByVehicle, vehicleId);
      const shares = (sharesByVehicle.get(vehicleId) ?? []).filter(
        (s) =>
          s.effectiveFrom <= period.periodEnd &&
          (s.effectiveTo === null || s.effectiveTo >= period.periodEnd),
      );
      if (shares.length === 0) continue;
      const splitAmounts = splitInteger(
        profitMinor,
        shares.map((s) => BigInt(s.shareBp)),
      );
      const idx = shares.findIndex((s) => s.userId === userId);
      // No row for this user on this vehicle in this period is a real 0% share (W-56), not a missing figure — findIndex's -1 skips the add rather than reading a fabricated splitAmounts[-1].
      if (idx !== -1) total += splitAmounts[idx] as bigint;
    }

    // No `?? 0n` here: sumManagementFeeObligationsForPeriodsBulk seeds every
    // id in periodIds itself, so a period this loop is iterating always has
    // an entry — a missing one would mean the two lists of periods disagree,
    // a real bug, not a legitimate zero.
    total += feeByPeriod.get(period.id) as bigint;
  }
  return total;
}

/**
 * A2/GAP-9/GAP-4/UC-67/W-52/W-53/GAP-74: "one page per partner, four
 * lines, plus the one he actually reads" — composed entirely from reads
 * that already exist. `putIn`/`takenOut` are all-time; `earned` stays the
 * currently open period only, for the "this month" figures that read
 * beside it. `balanceMinor` is the new, separate all-time figure GAP-74
 * added — `putIn + earned(all periods) − takenOut`, never `holdingMinor`
 * netted in (W-2). Reused rather than duplicated: `listVehicleMonthFigures`
 * for profit share (P11), `listPartnerCashPositions` for holding (P11).
 */
export async function getPartnerSummary(
  db: Reader,
  businessId: string,
  userId: string,
  displayName: string | null,
): Promise<PartnerSummary> {
  const period = await findOpenPeriodRow(db, businessId);
  if (!period) throw new NotFoundError("No open accounting period for this business");

  const [
    contributionsMinor,
    outOfPocketMinor,
    payoutTotals,
    managementFeeMinor,
    vehicleMonth,
    cashPositions,
    allTimeEarnedMinor,
  ] = await Promise.all([
    sumCapitalContributionsForUser(db, businessId, userId),
    sumOutOfPocketExpensesForUser(db, businessId, userId),
    sumPartnerPayoutsForUser(db, businessId, userId),
    sumManagementFeeObligationForPeriod(db, businessId, userId, period.id),
    listVehicleMonthFigures(db, businessId, period),
    listPartnerCashPositions(db, businessId),
    sumAllTimeEarnedForUser(db, businessId, userId),
  ]);

  const profitShareMinor = sumProfitShareForUser(vehicleMonth, userId);

  // The handler only reaches here after confirming `userId` is an active
  // member of `businessId` (`findBusinessMemberUserId`) — the same
  // membership `listPartnerCashPositions` scopes its own rows to — so a
  // matching row is guaranteed here, not a `?? 0n` guess at a missing
  // figure (W-56).
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- see the comment above
  const holdingMinor = cashPositions.find((p) => p.userId === userId)!.heldMinor;

  const balanceMinor =
    contributionsMinor +
    outOfPocketMinor +
    allTimeEarnedMinor -
    payoutTotals.payoutsMinor -
    payoutTotals.settlementsMinor;

  return {
    userId,
    displayName,
    period,
    putIn: {
      contributionsMinor: contributionsMinor as Minor,
      outOfPocketMinor: outOfPocketMinor as Minor,
    },
    takenOut: {
      payoutsMinor: payoutTotals.payoutsMinor as Minor,
      settlementsMinor: payoutTotals.settlementsMinor as Minor,
    },
    earned: {
      profitShareMinor: profitShareMinor as Minor,
      managementFeeMinor: managementFeeMinor as Minor,
    },
    holdingMinor: holdingMinor as Minor,
    balanceMinor: balanceMinor as Minor,
  };
}

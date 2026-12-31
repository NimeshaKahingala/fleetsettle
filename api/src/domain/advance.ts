import { newId, type BusinessDate, type Minor } from "@fleetsettle/shared";
import type { Writer } from "../db/client.js";
import { isPeriodClosedViolation, isUniqueViolation } from "../db/pg-error.js";
import {
  AdvanceAlreadyVoidedError,
  AdvanceSettlementAlreadyVoidedError,
  NotFoundError,
  PeriodClosedError,
  ReplacesTargetAlreadyReplacedError,
  ReplacesTargetNotVoidedError,
  ValidationError,
  VoidBlockedError,
  type VoidBlockingItem,
} from "../errors/app-error.js";
import { resolvePeriodLinkage } from "../queries/accounting-period.js";
import {
  findAdvanceByRequestKey,
  findAdvanceForBusiness,
  findAdvanceSettlementByRequestKey,
  findAdvanceSettlementForBusiness,
  findLiveSettlementsForAdvance,
  insertAdvance,
  insertAdvanceSettlement,
  sumSettledForAdvance,
  updateAdvanceStatus,
  voidAdvanceRow,
  voidAdvanceSettlementRow,
  type AdvanceRow,
} from "../queries/driver-money.js";
import { findTripForBusiness } from "../queries/trip.js";
import { assertSameEntry, saveOnce } from "./request-key.js";

export interface IssueAdvanceInput {
  businessId: string;
  driverId: string;
  tripId?: string;
  amountMinor: Minor;
  issuedOn: BusinessDate;
  issuedByUserId: string;
  replacesId?: string;
  /** GAP-279: a repeat with the same key returns the first advance (migration 0049). */
  requestKey?: string;
}

export interface IssuedAdvance {
  advance: AdvanceRow;
  settledMinor: Minor;
}

/**
 * F-6.3/UC-53. Not a cost — reconciled to zero, and INV-17 (trip.ts, P6)
 * blocks trip closure until it is.
 *
 * GAP-60/D-16: `replacesId` — see `createExpense`'s own comment for the shape.
 */
export async function issueAdvance(
  writer: Writer,
  input: IssueAdvanceInput,
): Promise<IssuedAdvance> {
  return saveOnce(
    input.requestKey,
    (requestKey) => findIssuedAdvance(writer, input, requestKey),
    () => insertNewAdvance(writer, input),
  );
}

/** GAP-279: what the first request recorded, for a repeat of it — with anything settled against it since. */
async function findIssuedAdvance(
  writer: Writer,
  input: IssueAdvanceInput,
  requestKey: string,
): Promise<IssuedAdvance | undefined> {
  const saved = await findAdvanceByRequestKey(writer, input.businessId, requestKey);
  if (!saved) return undefined;
  assertSameEntry(saved, {
    driverId: input.driverId,
    tripId: input.tripId,
    amountMinor: input.amountMinor,
    issuedOn: input.issuedOn,
    replacesId: input.replacesId,
  });
  return {
    advance: saved,
    settledMinor: (await sumSettledForAdvance(writer, saved.id)) as Minor,
  };
}

async function insertNewAdvance(writer: Writer, input: IssueAdvanceInput): Promise<IssuedAdvance> {
  const advanceId = newId();
  try {
    // GAP-178/B5: the period linkage and the replacesId checks read inside
    // the transaction that acts on them, not before it. Read outside, the
    // period they resolved against can close, or the target advance can be
    // replaced by someone else, between the check and the insert — and the
    // row lands carrying a posted_period_id for a month that is now settled.
    //
    // withActor (db/client.ts) also only attributes writes inside a real
    // transaction, which is why this was already wrapped (F-8.6).
    await writer.transaction(async (tx) => {
      // GAP-353: missing and not-yours are one answer. Migration 0051's foreign
      // key refuses both as well, but as an error the caller could not read.
      if (input.tripId !== undefined) {
        const trip = await findTripForBusiness(tx, input.businessId, input.tripId);
        if (!trip) throw new NotFoundError("No such trip in this business");
      }

      const linkage = await resolvePeriodLinkage(tx, input.businessId, input.issuedOn);
      if (!linkage)
        throw new PeriodClosedError("No accounting period covers this business date yet");

      if (input.replacesId !== undefined) {
        const target = await findAdvanceForBusiness(tx, input.businessId, input.replacesId);
        if (!target) throw new NotFoundError("No such advance in this business");
        if (target.voidedAt === null) throw new ReplacesTargetNotVoidedError();
        // Found by Gitar's review of PR #45: without this, replacesId could
        // name a voided advance against a *different* driver.
        if (target.driverId !== input.driverId) {
          throw new ValidationError("replacesId names an advance against a different driver");
        }
      }

      await insertAdvance(tx, {
        id: advanceId,
        businessId: input.businessId,
        driverId: input.driverId,
        ...(input.tripId !== undefined ? { tripId: input.tripId } : {}),
        amountMinor: input.amountMinor,
        issuedOn: input.issuedOn,
        issuedByUserId: input.issuedByUserId,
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
    if (isUniqueViolation(err, "advance_replaces_id_key")) {
      throw new ReplacesTargetAlreadyReplacedError();
    }
    throw err;
  }

  return {
    advance: {
      id: advanceId,
      businessId: input.businessId,
      driverId: input.driverId,
      tripId: input.tripId ?? null,
      amountMinor: input.amountMinor,
      issuedOn: input.issuedOn,
      status: "open",
      voidedAt: null,
      replacesId: input.replacesId ?? null,
    },
    settledMinor: 0n as Minor,
  };
}

export interface SettleAdvanceInput {
  businessId: string;
  advanceId: string;
  kind: "spent" | "returned" | "kept_as_fee";
  amountMinor: Minor;
  occurredOn: BusinessDate;
  replacesId?: string;
  /** GAP-279: a repeat with the same key returns the first settlement (migration 0049). */
  requestKey?: string;
}

export interface SettledAdvance {
  settlementId: string;
  advance: AdvanceRow;
  settledMinor: Minor;
}

/**
 * UC-53: "the advance closes at zero." Each settlement (spent / returned /
 * kept as fee) is its own row — DM §10.4 keeps no stored running total, so
 * this sums every settlement recorded so far and compares it to the
 * original amount to decide `open` / `part_settled` / `settled`.
 *
 * GAP-60/D-16: `replacesId` — see `createExpense`'s own comment for the shape.
 */
export async function settleAdvance(
  writer: Writer,
  input: SettleAdvanceInput,
): Promise<SettledAdvance> {
  return saveOnce(
    input.requestKey,
    (requestKey) => findRecordedSettlement(writer, input, requestKey),
    () => insertNewSettlement(writer, input),
  );
}

/** GAP-279: what the first request recorded, for a repeat of it — the advance as it stands now, which that settlement may have closed. */
async function findRecordedSettlement(
  writer: Writer,
  input: SettleAdvanceInput,
  requestKey: string,
): Promise<SettledAdvance | undefined> {
  const saved = await findAdvanceSettlementByRequestKey(writer, input.businessId, requestKey);
  if (!saved) return undefined;
  assertSameEntry(saved, {
    advanceId: input.advanceId,
    kind: input.kind,
    amountMinor: input.amountMinor,
    occurredOn: input.occurredOn,
    replacesId: input.replacesId,
  });
  const adv = await findAdvanceForBusiness(writer, input.businessId, saved.advanceId);
  if (!adv) throw new NotFoundError("No such advance in this business");
  return {
    settlementId: saved.id,
    advance: adv,
    settledMinor: (await sumSettledForAdvance(writer, saved.advanceId)) as Minor,
  };
}

async function insertNewSettlement(
  writer: Writer,
  input: SettleAdvanceInput,
): Promise<SettledAdvance> {
  return writer.transaction(async (tx) => {
    // GAP-178/B12: locked, so a concurrent voidAdvance cannot decide "no
    // settlements are live" while this one is landing.
    const adv = await findAdvanceForBusiness(tx, input.businessId, input.advanceId, true);
    if (!adv || adv.voidedAt !== null) throw new NotFoundError("No such advance in this business");

    const alreadySettled = await sumSettledForAdvance(tx, input.advanceId);
    const newSettled = alreadySettled + input.amountMinor;
    if (newSettled > adv.amountMinor) {
      throw new ValidationError("This settlement would exceed the advance's original amount");
    }

    const linkage = await resolvePeriodLinkage(tx, input.businessId, input.occurredOn);
    if (!linkage) throw new PeriodClosedError("No accounting period covers this business date yet");

    if (input.replacesId !== undefined) {
      const target = await findAdvanceSettlementForBusiness(tx, input.businessId, input.replacesId);
      if (!target) throw new NotFoundError("No such settlement in this business");
      if (target.voidedAt === null) throw new ReplacesTargetNotVoidedError();
      // Found by Gitar's review of PR #45: without this, replacesId could
      // name a voided settlement against a *different* advance.
      if (target.advanceId !== input.advanceId) {
        throw new ValidationError("replacesId names a settlement against a different advance");
      }
    }

    const settlementId = newId();
    try {
      await insertAdvanceSettlement(tx, {
        id: settlementId,
        businessId: input.businessId,
        advanceId: input.advanceId,
        kind: input.kind,
        amountMinor: input.amountMinor,
        occurredOn: input.occurredOn,
        postedPeriodId: linkage.postedPeriodId,
        ...(linkage.belongsToPeriodId !== null
          ? { belongsToPeriodId: linkage.belongsToPeriodId }
          : {}),
        ...(input.replacesId !== undefined ? { replacesId: input.replacesId } : {}),
        ...(input.requestKey !== undefined ? { requestKey: input.requestKey } : {}),
      });

      const status = newSettled >= adv.amountMinor ? "settled" : "part_settled";
      await updateAdvanceStatus(tx, input.advanceId, status);

      return {
        settlementId,
        advance: { ...adv, status },
        settledMinor: newSettled as Minor,
      };
    } catch (err) {
      if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
      if (isUniqueViolation(err, "advance_settlement_replaces_id_key")) {
        throw new ReplacesTargetAlreadyReplacedError();
      }
      throw err;
    }
  });
}

export interface VoidAdvanceSettlementInput {
  businessId: string;
  advanceId: string;
  settlementId: string;
  reason: string;
  userId: string;
}

export interface VoidedAdvanceSettlement {
  id: string;
  voidedAt: string;
  advance: AdvanceRow;
  settledMinor: Minor;
}

/**
 * GAP-12/W-61/INV-36 §3.5: void the settlement, recompute `advance.status`
 * from the live settlements that remain, using the exact arithmetic
 * `settleAdvance` already applies — `sumSettledForAdvance` already excludes
 * this row once voided (§3 read-side filter), so re-deriving is always
 * correct. Restores INV-17's trip-close block: a trip whose advance now
 * reads `open`/`part_settled` again cannot close until it is reconciled.
 */
export async function voidAdvanceSettlement(
  writer: Writer,
  input: VoidAdvanceSettlementInput,
): Promise<VoidedAdvanceSettlement> {
  try {
    return await writer.transaction(async (tx) => {
      const settlement = await findAdvanceSettlementForBusiness(
        tx,
        input.businessId,
        input.settlementId,
      );
      if (!settlement) throw new NotFoundError("No such settlement in this business");

      // NL-5: the URL's own parent segment (`/{id}/settlement/{settlementId}/void`)
      // is otherwise decorative — `findAdvanceSettlementForBusiness` only
      // scopes by business, so a settlement belonging to a different
      // advance would still be voided if this check were skipped, the same
      // gap `voidLoanPayment` (vehicle-loan.ts) already guards against.
      //
      // Before every state-specific error, not after (review of this PR): a
      // mismatched parent must be indistinguishable from a row that does not
      // exist. Checked after the already-voided branch, a voided settlement
      // belonging to someone else's advance answers 409 instead of 404 —
      // which confirms both that the id is real and what state it is in.
      if (settlement.advanceId !== input.advanceId) {
        throw new NotFoundError("No such settlement in this business");
      }
      if (settlement.voidedAt !== null) throw new AdvanceSettlementAlreadyVoidedError();

      const adv = await findAdvanceForBusiness(tx, input.businessId, settlement.advanceId, true);
      if (!adv) throw new NotFoundError("No such advance in this business");

      const voided = await voidAdvanceSettlementRow(tx, input.settlementId, {
        voidedReason: input.reason,
        voidedBy: input.userId,
      });
      if (!voided) throw new AdvanceSettlementAlreadyVoidedError();

      const settledMinor = await sumSettledForAdvance(tx, settlement.advanceId);
      const status =
        settledMinor >= adv.amountMinor ? "settled" : settledMinor > 0n ? "part_settled" : "open";
      if (status !== adv.status) await updateAdvanceStatus(tx, settlement.advanceId, status);

      return {
        id: input.settlementId,
        voidedAt: voided.voidedAt,
        advance: { ...adv, status },
        settledMinor: settledMinor as Minor,
      };
    });
  } catch (err) {
    if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
    throw err;
  }
}

export interface VoidAdvanceInput {
  businessId: string;
  advanceId: string;
  reason: string;
  userId: string;
}

export interface VoidedAdvance {
  id: string;
  voidedAt: string;
}

/**
 * GAP-12/W-61/INV-36 §3.6: refuses while any settlement against this
 * advance is still live — each is its own entered act (§2's governing
 * principle), so the manager voids those first, each with its own reason,
 * before the advance itself can go.
 */
export async function voidAdvance(writer: Writer, input: VoidAdvanceInput): Promise<VoidedAdvance> {
  try {
    // GAP-178/B12: same class as `voidObligation` — the settlement check reads
    // inside the transaction that voids. Read before it, a settlement can be
    // recorded against this advance between "nothing is live" and the void,
    // leaving a live settlement against a voided advance.
    const voided = await writer.transaction(async (tx) => {
      // GAP-178/B12: the lock, not just the transaction. A plain SELECT here
      // would not stop a settlement being inserted between this check and the
      // void — READ COMMITTED has no predicate locking, so "nothing is live"
      // is only true of rows that already exist. `settleAdvance` takes the
      // same lock on the same row, so the two serialize.
      const adv = await findAdvanceForBusiness(tx, input.businessId, input.advanceId, true);
      if (!adv) throw new NotFoundError("No such advance in this business");
      if (adv.voidedAt !== null) throw new AdvanceAlreadyVoidedError();

      const live = await findLiveSettlementsForAdvance(tx, input.advanceId);
      if (live.length > 0) {
        const items: VoidBlockingItem[] = live.map((s) => ({
          kind: "settlement",
          id: s.id,
          amountMinor: s.amountMinor.toString(),
        }));
        const totalMinor = live.reduce((sum, s) => sum + s.amountMinor, 0n);
        throw new VoidBlockedError(
          `Cannot void — ${live.length.toString()} settlement(s) totalling ` +
            `${totalMinor.toString()} are still against it. Void those first, each with its ` +
            "own reason",
          items,
        );
      }

      return voidAdvanceRow(tx, input.advanceId, {
        voidedReason: input.reason,
        voidedBy: input.userId,
      });
    });
    if (!voided) throw new AdvanceAlreadyVoidedError();
    return { id: input.advanceId, voidedAt: voided.voidedAt };
  } catch (err) {
    if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
    throw err;
  }
}

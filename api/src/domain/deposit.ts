import { newId, type BusinessDate, type Minor } from "@fleetsettle/shared";
import type { Tx, Writer } from "../db/client.js";
import { isPeriodClosedViolation, isUniqueViolation } from "../db/pg-error.js";
import {
  DepositMovementAlreadyVoidedError,
  DriverAlreadyHoldingDepositError,
  NotFoundError,
  PartyArchivedError,
  PeriodClosedError,
  ReplacesTargetAlreadyReplacedError,
  ReplacesTargetNotVoidedError,
  RequestKeyReusedError,
  ValidationError,
  VoidBlockedError,
} from "../errors/app-error.js";
import { resolvePeriodLinkage } from "../queries/accounting-period.js";
import { lockCustomersForShare } from "../queries/customer.js";
import { lockDriversForShare } from "../queries/driver.js";
import {
  findDepositForBusiness,
  findDepositMovementByRequestKey,
  findDepositMovementForBusiness,
  hasUndoneAppliedWith,
  findHeldDepositForDriver,
  findNewestLiveDrawMovement,
  insertDeposit,
  insertDepositMovement,
  listDepositMovementsForDeposit,
  sumDepositMovements,
  updateDepositStatus,
  voidDepositMovementRow,
  type DepositMovementByRequestKeyRow,
  type DepositRequestDetails,
  type DepositRow,
} from "../queries/driver-money.js";
import {
  findObligationForDepositApply,
  findOutstandingObligationsForParty,
  updateObligationSettled,
} from "../queries/obligation.js";
import { computeObligationStatus, stillOwed } from "./obligation-status.js";
import { assertSameEntry, saveOnce } from "./request-key.js";

export interface TakeDriverDepositInput {
  businessId: string;
  driverId: string;
  amountMinor: Minor;
  occurredOn: BusinessDate;
  userId: string;
}

export interface TakenDeposit {
  depositId: string;
  movementId: string;
}

/** F-6.7/UC-58/W-8, one transaction: `deposit` and its first movement — INV-4, never income, in any month. */
export async function takeDriverDeposit(
  writer: Writer,
  input: TakeDriverDepositInput,
): Promise<TakenDeposit> {
  return writer.transaction(async (tx) => {
    const linkage = await resolvePeriodLinkage(tx, input.businessId, input.occurredOn);
    if (!linkage) throw new PeriodClosedError("No accounting period covers this business date yet");

    const depositId = newId();
    const movementId = newId();
    try {
      await insertDeposit(tx, {
        id: depositId,
        businessId: input.businessId,
        partyType: "driver",
        partyDriverId: input.driverId,
      });
      await insertDepositMovement(tx, {
        id: movementId,
        businessId: input.businessId,
        depositId,
        movementType: "taken",
        amountMinor: input.amountMinor,
        occurredOn: input.occurredOn,
        postedPeriodId: linkage.postedPeriodId,
        ...(linkage.belongsToPeriodId !== null
          ? { belongsToPeriodId: linkage.belongsToPeriodId }
          : {}),
        createdBy: input.userId,
      });
    } catch (err) {
      if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
      // M-10, 31 Aug 2026: migration 0038's own partial unique index —
      // idempotency lives in the constraint, this only gives the violation
      // a friendly name (CLAUDE.md → Writes).
      if (isUniqueViolation(err, "deposit_one_held_per_driver")) {
        throw new DriverAlreadyHoldingDepositError();
      }
      throw err;
    }

    return { depositId, movementId };
  });
}

export interface RecordDepositMovementInput {
  businessId: string;
  depositId: string;
  movementType: "topped_up" | "reduced" | "applied" | "refunded" | "retained";
  amountMinor: Minor;
  occurredOn: BusinessDate;
  reason?: string;
  userId: string;
  replacesId?: string;
  /** GAP-6/F-2.7: which obligation this `applied` movement settles — required exactly when `movementType` is `'applied'`, refused otherwise. */
  obligationId?: string;
  /** GAP-279: a repeat with the same key returns the first movement (migration 0049). */
  requestKey?: string;
  /** Which request this movement comes from; `"movement"` when absent. */
  via?: DepositRequestDetails["via"];
  /** The first movement of the apply this one belongs to. */
  appliedWithId?: string;
}

export interface RecordedDepositMovement {
  movementId: string;
  deposit: DepositRow;
  heldMinor: Minor;
}

const ADDS = new Set(["topped_up"]);

/**
 * Second-round review of GAP-232 (2): what a void that would put a driver
 * deposit back to `held` beside another `held` one says instead of a raw 500.
 * Third round: it does not say which is newer — the one in the way can be the
 * older (void A's apply, then B's refund), so the words only name "another".
 */
const OTHER_DEPOSIT_HELD =
  "He already holds another deposit, so this one cannot be put back as held. Settle the one he holds first, then void this.";

/**
 * GAP-232 follow-up: the final status each kind of draw gives a deposit it
 * empties. Every draw is here — the first GAP-232 pass left `applied` and
 * `reduced` out, so a deposit emptied by either sat `held`/`hold_window` at
 * Rs 0 forever, and whether it did depended only on the order of the last
 * two movements (retain then apply stayed open; apply then retain did not).
 * `reduced` is part of his money handed back while the arrangement goes on
 * (ST-3's `topped_up / reduced`) — reduced to nothing, all of it has gone
 * back to him, which is what `released` means.
 */
const TERMINAL: Record<
  Exclude<RecordDepositMovementInput["movementType"], "topped_up">,
  DepositRow["status"]
> = {
  applied: "applied",
  reduced: "released",
  refunded: "released",
  retained: "retained",
};

/**
 * GAP-232: the one rule for when a deposit is finished — **only when nothing
 * is left in it**, and then by whichever draw emptied it. A refund or retain
 * of *part* leaves the rest as money still owed back, so the deposit keeps its
 * open status (`openStatus`: `held`, or `hold_window` once a hold has set a
 * release date) — still in `sumDepositsHeld`, still on the release list,
 * still movable. Before this, any `retained` movement — even 5,000 of 20,000
 * — settled the whole deposit and the other 15,000 vanished from every
 * liability report with no action left that could move it.
 *
 * Whichever draw empties it decides the name (`TERMINAL`) — an apply that
 * takes the last of it gives `applied`, so a deposit emptied *by a draw* never
 * sits open at Rs 0 (and, for a driver, never holds
 * `deposit_one_held_per_driver` against his next deposit). A partial apply
 * still leaves it open. **One Rs 0 open deposit does remain, deliberately:**
 * one whose only `taken` was voided and that has no draws (`newestDraw`
 * undefined) stays `held` at Rs 0. That is acceptable — nothing was drawn,
 * so there is no draw to name its end. For a driver it does still answer a
 * fresh `takeDriverDeposit` with `DriverAlreadyHoldingDepositError` (the
 * `deposit_one_held_per_driver` index), but the open deposit is reusable —
 * a top-up puts money back into it — so nothing is stranded.
 *
 * Used both forward (`recordDepositMovementTx`, where the draw just written
 * is the newest) and on a void (`voidDepositMovement`, where it is the newest
 * one still live), so the two can never disagree about the same history.
 */
function depositStatusFor(
  heldMinor: bigint,
  newestDraw: RecordDepositMovementInput["movementType"] | undefined,
  openStatus: DepositRow["status"],
): DepositRow["status"] {
  if (heldMinor > 0n || newestDraw === undefined || newestDraw === "topped_up") return openStatus;
  return TERMINAL[newestDraw];
}

/**
 * F-2.7/F-6.7: later movements against the same held deposit — refund in
 * full, apply against arrears (deliberate, recorded, never automatic,
 * UC-58), or top up. §6.13/INV-4: the balance is the SUM of movements
 * (DM §10.4), never a stored figure this write has to keep in sync.
 * GAP-232: the deposit is settled only by the draw that empties it
 * (`depositStatusFor`) — a part refunded or retained leaves it open.
 *
 * GAP-6/F-2.7: `movementType: 'applied'` requires `obligationId` — the
 * column `deposit_movement.obligation_id` has carried since `0001` ("when
 * applied against what is owed") with nothing ever reading or writing it.
 * Deliberately **not** `recordPayment`'s `allocateAgainstOldest`: this is
 * money already held, not money arriving now, so applying it must never
 * mint a `payment` row — it moves `obligation.settled_minor` directly, in
 * the same transaction as the movement, the same "settle from money held
 * elsewhere" shape `credit-forward.ts` already uses for a payment surplus.
 * The named obligation must belong to this business, must not be voided,
 * must be `owed_to_us` (a deposit can only offset what its own party owes
 * *us*, never the reverse), must belong to the *same party* as the deposit,
 * and the application must not exceed what remains outstanding on it —
 * over-applying would manufacture settled money nobody actually owed.
 */
/**
 * The transactional core of `recordDepositMovement`, taking an already-open
 * `tx` rather than opening its own — so a caller settling several movements
 * in one sweep (`lease-closure.ts`'s `settleLeaseDeposit` "apply" action)
 * can compose them into a single all-or-nothing transaction instead of one
 * commit per movement.
 *
 * GAP-230: `allowedStatuses` defaults to `["held"]`, the only status the
 * public `/movement` endpoint may ever write against — never part of
 * `RecordDepositMovementInput` itself, since it is not a caller's choice to
 * make on the wire. `releaseHeldDeposit` below is the one caller that passes
 * `["hold_window"]` instead: the same insert/obligation/period logic, aimed
 * at the one other status a deposit is ever settled from.
 */
export async function recordDepositMovementTx(
  tx: Tx,
  input: RecordDepositMovementInput,
  allowedStatuses: DepositRow["status"][] = ["held"],
): Promise<RecordedDepositMovement> {
  // GAP-178/B10: the parent row is locked before the held balance is summed.
  // Without it, two concurrent draws both read the same `held`, both pass the
  // check below, and both insert — a deposit of 20,000 pays out 30,000 and
  // the sum of its movements exceeds it permanently, with every individual
  // row valid.
  //
  // The lock must be on the parent, not on `deposit_movement`: under READ
  // COMMITTED a row lock on the existing movements does not block a
  // concurrent INSERT of a new one, so summing them proves nothing about what
  // another transaction is about to add.
  const dep = await findDepositForBusiness(tx, input.businessId, input.depositId, true);
  if (!dep) throw new NotFoundError("No such deposit in this business");
  if (!allowedStatuses.includes(dep.status)) {
    throw new ValidationError(`This deposit is already ${dep.status}`);
  }
  // Second review of GAP-231: a top-up adds money, and a deposit left open
  // at Rs 0 does not stop its party being archived — so this is the other
  // way an archived party could come to hold money again.
  if (ADDS.has(input.movementType)) await refuseIfPartyArchived(tx, dep, "topUp");

  const held = await sumDepositMovements(tx, input.depositId);
  const isDraw = !ADDS.has(input.movementType);
  if (isDraw && input.amountMinor > held) {
    throw new ValidationError("This movement would draw the deposit below zero");
  }

  if (input.movementType === "applied" && input.obligationId === undefined) {
    throw new ValidationError("obligationId is required when movementType is 'applied'");
  }
  if (input.movementType !== "applied" && input.obligationId !== undefined) {
    throw new ValidationError("obligationId is only valid when movementType is 'applied'");
  }

  let obligationSettlement: { id: string; settledMinor: bigint; status: string } | undefined;
  if (input.obligationId !== undefined) {
    const ob = await findObligationForDepositApply(tx, input.businessId, input.obligationId, true);
    if (!ob) throw new NotFoundError("No such obligation in this business");
    if (ob.voidedAt !== null) throw new ValidationError("This obligation has been voided");
    if (ob.direction !== "owed_to_us") {
      throw new ValidationError("A deposit can only be applied against money owed to the business");
    }
    const sameParty =
      dep.partyType === ob.partyType &&
      (dep.partyType === "customer"
        ? dep.partyCustomerId === ob.partyCustomerId
        : dep.partyDriverId === ob.partyDriverId);
    if (!sameParty) {
      throw new ValidationError("This obligation belongs to a different party than the deposit");
    }
    // GAP-203/H-1/D2: a written-off portion is never collectible, so it is
    // never "outstanding" for a deposit to apply against.
    const outstanding = stillOwed(ob);
    if (input.amountMinor > outstanding) {
      throw new ValidationError("This application exceeds what is outstanding on this obligation");
    }
    const settledMinor = ob.settledMinor + input.amountMinor;
    const status = computeObligationStatus(
      ob.amountMinor,
      settledMinor,
      ob.waivedMinor,
      ob.writtenOffMinor,
    );
    obligationSettlement = { id: input.obligationId, settledMinor, status };
  }

  const linkage = await resolvePeriodLinkage(tx, input.businessId, input.occurredOn);
  if (!linkage) throw new PeriodClosedError("No accounting period covers this business date yet");

  if (input.replacesId !== undefined) {
    const target = await findDepositMovementForBusiness(tx, input.businessId, input.replacesId);
    if (!target) throw new NotFoundError("No such deposit movement in this business");
    if (target.voidedAt === null) throw new ReplacesTargetNotVoidedError();
    // Found by Gitar's review of PR #45: without this, replacesId could
    // name a voided movement against a *different* deposit.
    if (target.depositId !== input.depositId) {
      throw new ValidationError("replacesId names a movement against a different deposit");
    }
  }

  const movementId = newId();
  try {
    await insertDepositMovement(tx, {
      id: movementId,
      businessId: input.businessId,
      depositId: input.depositId,
      movementType: input.movementType,
      amountMinor: input.amountMinor,
      occurredOn: input.occurredOn,
      ...(input.reason !== undefined ? { reason: input.reason } : {}),
      ...(input.obligationId !== undefined ? { obligationId: input.obligationId } : {}),
      postedPeriodId: linkage.postedPeriodId,
      ...(linkage.belongsToPeriodId !== null
        ? { belongsToPeriodId: linkage.belongsToPeriodId }
        : {}),
      createdBy: input.userId,
      ...(input.replacesId !== undefined ? { replacesId: input.replacesId } : {}),
      ...(input.requestKey !== undefined
        ? { requestKey: input.requestKey, requestDetails: { via: input.via ?? "movement" } }
        : {}),
      ...(input.appliedWithId !== undefined ? { appliedWithId: input.appliedWithId } : {}),
    });
  } catch (err) {
    if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
    if (isUniqueViolation(err, "deposit_movement_replaces_id_key")) {
      throw new ReplacesTargetAlreadyReplacedError();
    }
    throw err;
  }

  if (obligationSettlement !== undefined) {
    await updateObligationSettled(tx, input.businessId, obligationSettlement.id, {
      settledMinor: obligationSettlement.settledMinor,
      status: obligationSettlement.status,
    });
  }

  const newHeld = ADDS.has(input.movementType)
    ? held + input.amountMinor
    : held - input.amountMinor;
  // GAP-232: `dep.status` is already open here (`allowedStatuses` admits
  // nothing else), so it is the status the remainder keeps if anything is left.
  const newStatus = depositStatusFor(newHeld, input.movementType, dep.status);
  if (newStatus !== dep.status) await updateDepositStatus(tx, input.depositId, newStatus);

  return {
    movementId,
    deposit: { ...dep, status: newStatus },
    heldMinor: newHeld as Minor,
  };
}

/**
 * The statuses the public `POST /api/deposit/{id}/movement` may write
 * against. Draws stay `held` only — a deposit on hold is drawn from by
 * `releaseHeldDeposit`, with its own rules (GAP-230). A `topped_up` may also
 * land on a `hold_window` deposit (GAP-231 review, B1b): adding money to a
 * deposit on hold keeps it held and on hold, and it is the only way to
 * re-enter a handover amount whose `taken` was voided after the hold began —
 * without it that deposit sits at Rs 0 with every exit refused.
 */
export function statusesAcceptingMovement(
  movementType: RecordDepositMovementInput["movementType"],
): DepositRow["status"][] {
  return movementType === "topped_up" ? ["held", "hold_window"] : ["held"];
}

export async function recordDepositMovement(
  writer: Writer,
  input: RecordDepositMovementInput,
  allowedStatuses: DepositRow["status"][] = ["held"],
): Promise<RecordedDepositMovement> {
  return saveOnce(
    input.requestKey,
    (requestKey) =>
      findRecordedMovement(writer, input.businessId, requestKey, {
        via: "movement",
        depositId: input.depositId,
        movementType: input.movementType,
        amountMinor: input.amountMinor,
        occurredOn: input.occurredOn,
        reason: input.reason,
        obligationId: input.obligationId,
        replacesId: input.replacesId,
      }),
    () => writer.transaction((tx) => recordDepositMovementTx(tx, input, allowedStatuses)),
  );
}

type SavedMovement = DepositMovementByRequestKeyRow & {
  leaseId: string | null;
  via: DepositRequestDetails["via"] | null;
};

/** GAP-279: what the first request recorded, for a repeat of it — the deposit as it stands now, which that movement may have emptied. */
async function findRecordedMovement(
  writer: Writer,
  businessId: string,
  requestKey: string,
  asked: Parameters<typeof assertSameEntry<SavedMovement>>[1],
): Promise<RecordedDepositMovement | undefined> {
  const saved = await findDepositMovementByRequestKey(writer, businessId, requestKey);
  if (!saved) return undefined;
  const dep = await findDepositForBusiness(writer, businessId, saved.depositId);
  if (!dep) throw new NotFoundError("No such deposit in this business");
  assertSameEntry(
    { ...saved, leaseId: dep.leaseId, via: saved.requestDetails?.via ?? null },
    asked,
  );
  if (await hasUndoneAppliedWith(writer, saved.id)) throw RequestKeyReusedError.sinceCancelled();
  return {
    movementId: saved.id,
    deposit: dep,
    heldMinor: (await sumDepositMovements(writer, dep.id)) as Minor,
  };
}

const DISPOSAL_MOVEMENT = {
  refund: "refunded",
  retain: "retained",
  apply: "applied",
  hold: undefined, // moves no money, so leaves no movement to find
} as const;

/**
 * GAP-279: `findRecordedMovement` for a deposit handed back, kept or applied
 * in one tap, here or at a rental's closing. Only what the person chose is
 * compared: how much a refund came to, and which dues an apply settled, were
 * worked out at the time, and an amount or a reason sent with either is
 * ignored then as it is now. An apply can write several movements; the first
 * carries the key, and undoing any of them is undoing part of the entry.
 */
export async function findRecordedDisposal(
  writer: Writer,
  input: {
    businessId: string;
    of: { via: "release"; depositId: string } | { via: "settle-deposit"; leaseId: string };
    action: keyof typeof DISPOSAL_MOVEMENT;
    amountMinor?: Minor;
    reason?: string;
    occurredOn: BusinessDate;
  },
  requestKey: string,
): Promise<RecordedDepositMovement | undefined> {
  return findRecordedMovement(writer, input.businessId, requestKey, {
    ...input.of,
    movementType: DISPOSAL_MOVEMENT[input.action],
    occurredOn: input.occurredOn,
    ...(input.action === "retain" ? { amountMinor: input.amountMinor, reason: input.reason } : {}),
  });
}

export interface VoidDepositMovementInput {
  businessId: string;
  depositId: string;
  movementId: string;
  reason: string;
  userId: string;
}

export interface VoidedDepositMovement {
  id: string;
  voidedAt: string;
  deposit: DepositRow;
  heldMinor: Minor;
}

/** Words for each way money could come back into an archived party's deposit, in the interface's own "Unarchive". */
const ARCHIVED_REFUSAL = {
  void: (party: string) =>
    `This ${party} has been archived, and voiding this would put money back into their deposit — unarchive them first, then void it`,
  topUp: (party: string) =>
    `This ${party} has been archived, so nothing can be added to their deposit — unarchive them first, then top it up`,
} as const;

/**
 * GAP-231 review (F1, and its second review): INV-35 archives a party only
 * once his deposit holds nothing, and the archive guard is `BEFORE INSERT`
 * on other tables only — so nothing else stops money coming back into an
 * archived party's deposit. Both ways it can — voiding a draw, and a top-up
 * — call this, for either party type. The party row is locked `FOR SHARE`
 * after the deposit row (the order every deposit write takes), so an archive
 * landing in between waits rather than slips past.
 */
async function refuseIfPartyArchived(
  tx: Tx,
  dep: DepositRow,
  action: keyof typeof ARCHIVED_REFUSAL,
): Promise<void> {
  const archivedAt =
    dep.partyType === "customer" && dep.partyCustomerId !== null
      ? (await lockCustomersForShare(tx, [dep.partyCustomerId])).get(dep.partyCustomerId)
      : dep.partyDriverId !== null
        ? (await lockDriversForShare(tx, [dep.partyDriverId])).get(dep.partyDriverId)
        : null;
  if (archivedAt !== null && archivedAt !== undefined) {
    throw new PartyArchivedError(ARCHIVED_REFUSAL[action](dep.partyType));
  }
}

/**
 * GAP-12/W-61/INV-36 §3.3/§3.4: void the movement, then recompute
 * `deposit.status` from what's left live — GAP-232: if anything is still
 * held, the deposit is open (`hold_window` if `hold_release_date` is set —
 * F-2.7/W-29 sets that outside the movement history — else `held`); only an
 * emptied deposit takes a final status, from the newest live draw
 * (`depositStatusFor`, the same rule the forward write applies). Fully
 * derivable, no new stored state — and this runs on every void regardless
 * of which movement was voided, since re-deriving is always correct. It also
 * repairs, on its first void, a deposit an earlier partial retain had wrongly
 * settled.
 *
 * GAP-6 follow-up: an `applied` movement also settled an obligation
 * directly (`recordDepositMovementTx`'s own `obligationSettlement`, never
 * a `payment` row) — voiding it must undo that too, or the held balance
 * comes back *and* the obligation still reads settled, the same double
 * count `voidOffset`/`voidWriteOff` already guard against for their own
 * obligation touches. Obligation locked FOR UPDATE before the movement
 * itself is voided, same lock order `recordDepositMovementTx` takes.
 */
export async function voidDepositMovement(
  writer: Writer,
  input: VoidDepositMovementInput,
): Promise<VoidedDepositMovement> {
  try {
    return await writer.transaction(async (tx) => {
      const movement = await findDepositMovementForBusiness(tx, input.businessId, input.movementId);
      if (!movement) throw new NotFoundError("No such deposit movement in this business");

      // NL-5: the URL's own parent segment (`/{id}/movement/{movementId}/void`)
      // is otherwise decorative — `findDepositMovementForBusiness` only
      // scopes by business, so a movement belonging to a different deposit
      // would still be voided if this check were skipped. Before the
      // already-voided branch, so a parent mismatch always looks like
      // absence rather than leaking the row's existence and state as a 409.
      if (movement.depositId !== input.depositId) {
        throw new NotFoundError("No such deposit movement in this business");
      }
      if (movement.voidedAt !== null) throw new DepositMovementAlreadyVoidedError();

      // GAP-178/B10: same parent lock, same order as `recordDepositMovementTx`
      // — voiding a movement changes the held balance a concurrent draw is
      // checking against, so the two must serialize on the same row.
      const dep = await findDepositForBusiness(tx, input.businessId, movement.depositId, true);
      if (!dep) throw new NotFoundError("No such deposit in this business");

      // GAP-231 review (F1)/INV-35: voiding a draw puts money back into the
      // deposit; an archived party must not end up holding money.
      if (movement.movementType !== "taken" && movement.movementType !== "topped_up") {
        await refuseIfPartyArchived(tx, dep, "void");
      }

      // GAP-234/INV-36 "cascade or refuse": money already paid out, applied
      // or retained came out of what this movement put in. Voiding it would
      // leave the deposit holding less than nothing, so it is refused, naming
      // every live draw — each was entered in its own right, and is voided
      // first if it was the mistake.
      if (movement.movementType === "taken" || movement.movementType === "topped_up") {
        const heldNow = await sumDepositMovements(tx, movement.depositId);
        if (heldNow - movement.amountMinor < 0n) {
          const history = await listDepositMovementsForDeposit(
            tx,
            input.businessId,
            movement.depositId,
          );
          const blocking = history
            .filter(
              (m) =>
                m.voidedAt === null && m.movementType !== "taken" && m.movementType !== "topped_up",
            )
            .map((m) => ({
              kind: "deposit_movement",
              id: m.id,
              amountMinor: m.amountMinor.toString(),
            }));
          throw new VoidBlockedError(
            "Money has already been drawn out of this deposit against this amount — void those first",
            blocking,
          );
        }
      }

      if (movement.obligationId !== null) {
        const ob = await findObligationForDepositApply(
          tx,
          input.businessId,
          movement.obligationId,
          true,
        );
        if (ob && ob.voidedAt === null) {
          const settledMinor = ob.settledMinor - movement.amountMinor;
          const status = computeObligationStatus(
            ob.amountMinor,
            settledMinor,
            ob.waivedMinor,
            ob.writtenOffMinor,
          );
          await updateObligationSettled(tx, input.businessId, ob.id, { settledMinor, status });
        }
      }

      const voided = await voidDepositMovementRow(tx, input.movementId, {
        voidedReason: input.reason,
        voidedBy: input.userId,
      });
      if (!voided) throw new DepositMovementAlreadyVoidedError();

      // GAP-232: the balance decides first — anything still held keeps the
      // deposit open; only an emptied one takes its status from the newest
      // live draw (`depositStatusFor`, the same rule the forward write uses).
      const heldMinor = await sumDepositMovements(tx, movement.depositId);
      const newestDraw = await findNewestLiveDrawMovement(tx, movement.depositId);
      const newStatus = depositStatusFor(
        heldMinor,
        newestDraw?.movementType,
        dep.holdReleaseDate !== null ? "hold_window" : "held",
      );
      // Second-round review of GAP-232 (2): reopening a finished driver
      // deposit as `held` collides with `deposit_one_held_per_driver` if he
      // holds another one (older or newer) — a raw 23505 before. Refused here, in
      // words he can act on, naming the deposit he holds; the catch below maps
      // the constraint itself too, should a concurrent take slip past this.
      // GAP-231: a driver's deposit only. `deposit_one_held_per_driver` is
      // `WHERE party_type = 'driver'` (migration 0038) and DM §10.4 makes no
      // one-held promise for a customer, who may hold one per lease — so a
      // customer's deposit reopens beside another held one without refusal.
      if (
        newStatus === "held" &&
        dep.status !== "held" &&
        dep.partyType === "driver" &&
        dep.partyDriverId !== null
      ) {
        const other = await findHeldDepositForDriver(tx, input.businessId, dep.partyDriverId);
        if (other !== undefined && other.id !== dep.id) {
          const otherHeld = await sumDepositMovements(tx, other.id);
          throw new VoidBlockedError(OTHER_DEPOSIT_HELD, [
            { kind: "deposit", id: other.id, amountMinor: otherHeld.toString() },
          ]);
        }
      }
      if (newStatus !== dep.status) {
        await updateDepositStatus(tx, movement.depositId, newStatus);
      }

      return {
        id: input.movementId,
        voidedAt: voided.voidedAt,
        deposit: { ...dep, status: newStatus },
        heldMinor: heldMinor as Minor,
      };
    });
  } catch (err) {
    if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
    if (isUniqueViolation(err, "deposit_one_held_per_driver")) {
      throw new VoidBlockedError(OTHER_DEPOSIT_HELD, []);
    }
    throw err;
  }
}

export interface TakeCustomerDepositInput {
  businessId: string;
  leaseId: string;
  customerId: string;
  amountMinor: Minor;
  occurredOn: BusinessDate;
  userId: string;
}

/**
 * F-2.1/UC-16: the lease-side counterpart to `takeDriverDeposit` above — a
 * `deposit` row plus its first `taken` movement, INV-4 never income. Split
 * into a `tx`-taking core and a `writer`-wrapping caller (the same shape
 * `generateNextBillingPeriodTx`/`generateNextBillingPeriod` already uses) so
 * `startLease` can take the handover deposit inside its own single
 * transaction rather than opening a second one.
 */
export async function takeCustomerDepositTx(
  tx: Tx,
  input: TakeCustomerDepositInput,
): Promise<TakenDeposit> {
  const linkage = await resolvePeriodLinkage(tx, input.businessId, input.occurredOn);
  if (!linkage) throw new PeriodClosedError("No accounting period covers this business date yet");

  const depositId = newId();
  const movementId = newId();
  try {
    await insertDeposit(tx, {
      id: depositId,
      businessId: input.businessId,
      partyType: "customer",
      partyCustomerId: input.customerId,
      leaseId: input.leaseId,
    });
    await insertDepositMovement(tx, {
      id: movementId,
      businessId: input.businessId,
      depositId,
      movementType: "taken",
      amountMinor: input.amountMinor,
      occurredOn: input.occurredOn,
      postedPeriodId: linkage.postedPeriodId,
      ...(linkage.belongsToPeriodId !== null
        ? { belongsToPeriodId: linkage.belongsToPeriodId }
        : {}),
      createdBy: input.userId,
    });
  } catch (err) {
    if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
    throw err;
  }

  return { depositId, movementId };
}

export async function takeCustomerDeposit(
  writer: Writer,
  input: TakeCustomerDepositInput,
): Promise<TakenDeposit> {
  return writer.transaction((tx) => takeCustomerDepositTx(tx, input));
}

export interface ReleaseHeldDepositInput {
  businessId: string;
  depositId: string;
  action: "refund" | "retain" | "apply";
  /** Required for "retain" — a portion, never assumed to be everything held. */
  amountMinor?: Minor;
  /** Required for "retain" (a reason for keeping someone's money, W-26). Owner, 13 Sept 2026: a reason is enough — this never needs a linked charge. */
  reason?: string;
  occurredOn: BusinessDate;
  userId: string;
  /** GAP-279: a repeat with the same key returns the first release (migration 0049). */
  requestKey?: string;
}

export interface ReleasedDeposit {
  depositId: string;
  status: DepositRow["status"];
  heldMinor: Minor;
}

/**
 * GAP-230/F-2.7: `settleLeaseDeposit`'s own three disposal actions —
 * refund in full, retain a portion (a reason, never a linked charge — the
 * owner's own answer, 13 Sept 2026), or apply against what is owed — aimed
 * at the one other status a deposit is ever settled from. F-2.6 step 6
 * already puts a deposit into `hold_window` on purpose (a manager choosing
 * to hold it for the configured window); until this function, nothing
 * accepted anything but `held`, so a held-then-`hold_window` deposit could
 * never actually be paid back (`GET /api/home/deposit-releases` listed it
 * forever).
 *
 * Deliberately not lease-scoped, unlike `settleLeaseDeposit`: that function
 * looks the deposit up through its lease and requires the lease past step 1,
 * both meaningless here — a deposit only ever reaches `hold_window` via that
 * same function's own "hold" action, which already required exactly that.
 * This one is reached by deposit id alone, from `DepositReleasesScreen`
 * (the owner's own answer on where the action lives).
 *
 * Early release is allowed (the owner's third answer) — `hold_release_date`
 * is a default the "hold" action sets, never a gate this function checks.
 *
 * `recordDepositMovementTx`'s own `allowedStatuses` guard is what refuses a
 * second settlement: once a `refund` (always the whole balance) or a `retain`
 * of everything left lands, the deposit's status moves off `hold_window`
 * (`released`/`retained`), and a retry finds a status no longer in
 * `["hold_window"]` and 400s rather than moving money twice.
 *
 * GAP-232: a `retain` of *part* leaves the deposit in `hold_window` with the
 * rest still held — on the release list, in the cash position, and still
 * refundable here. It is a continuation, the same as a partial `apply`
 * always was: a follow-up call disposes of what remains. The cost is that a
 * genuinely repeated partial retain is not refused by status; what stops it
 * is `requestKey` (GAP-279), when the client sends one. A duplicate is undone by voiding it: since
 * GAP-231 the void endpoint takes a customer's deposit too, and the customer
 * screen lists its deposits with a Void on each live handover, top-up,
 * refund and retain — the movements a screen can enter again (UI M-44).
 */
export async function releaseHeldDeposit(
  writer: Writer,
  input: ReleaseHeldDepositInput,
): Promise<ReleasedDeposit> {
  return saveOnce(
    input.requestKey,
    async (requestKey) => {
      const of = { via: "release", depositId: input.depositId } as const;
      const saved = await findRecordedDisposal(writer, { ...input, of }, requestKey);
      if (!saved) return undefined;
      return {
        depositId: saved.deposit.id,
        status: saved.deposit.status,
        heldMinor: saved.heldMinor,
      };
    },
    () => disposeOfHeldDeposit(writer, input),
  );
}

async function disposeOfHeldDeposit(
  writer: Writer,
  input: ReleaseHeldDepositInput,
): Promise<ReleasedDeposit> {
  if (input.action === "retain") {
    if (input.amountMinor === undefined) {
      throw new ValidationError("amountMinor is required to retain part of a deposit");
    }
    const retained: RecordDepositMovementInput = {
      businessId: input.businessId,
      depositId: input.depositId,
      movementType: "retained",
      amountMinor: input.amountMinor,
      occurredOn: input.occurredOn,
      ...(input.reason !== undefined ? { reason: input.reason } : {}),
      userId: input.userId,
      via: "release",
      ...(input.requestKey !== undefined ? { requestKey: input.requestKey } : {}),
    };
    const result = await writer.transaction((tx) =>
      recordDepositMovementTx(tx, retained, ["hold_window"]),
    );
    return {
      depositId: input.depositId,
      status: result.deposit.status,
      heldMinor: result.heldMinor,
    };
  }

  if (input.action === "refund") {
    // GAP-235: the deposit is found — business-scoped, locked — *before* its
    // balance is read, inside the same transaction as the refund. Reading
    // the balance first (unscoped) made a nonexistent id answer 400
    // ("nothing held") where another business's answered 404: an existence
    // signal. And the amount refunded is now the balance under the lock,
    // never one a concurrent movement could have changed.
    const result = await writer.transaction(async (tx) => {
      const dep = await findDepositForBusiness(tx, input.businessId, input.depositId, true);
      if (!dep) throw new NotFoundError("No such deposit in this business");
      if (dep.status !== "hold_window") {
        throw new ValidationError(`This deposit is already ${dep.status}`);
      }
      const heldBefore = await sumDepositMovements(tx, input.depositId);
      // code-review, 14 Sept 2026: without this a zero refund amount fails
      // `deposit_movement`'s own `CHECK (amount_minor > 0)` as a raw 500.
      if (heldBefore <= 0n) {
        throw new ValidationError("Nothing is held on this deposit to refund");
      }
      return recordDepositMovementTx(
        tx,
        {
          businessId: input.businessId,
          depositId: input.depositId,
          movementType: "refunded",
          amountMinor: heldBefore as Minor,
          occurredOn: input.occurredOn,
          userId: input.userId,
          via: "release",
          ...(input.requestKey !== undefined ? { requestKey: input.requestKey } : {}),
        },
        ["hold_window"],
      );
    });
    return {
      depositId: input.depositId,
      status: result.deposit.status,
      heldMinor: result.heldMinor,
    };
  }

  // "apply" — the whole sweep is one transaction, obligations locked for its
  // duration (GAP-5a discipline), the identical shape `settleLeaseDeposit`'s
  // own "apply" already uses.
  const dep = await findDepositForBusiness(writer, input.businessId, input.depositId);
  if (!dep) throw new NotFoundError("No such deposit in this business");
  // code-review, 14 Sept 2026: an upfront check, matching `settleLeaseDeposit`'s
  // own single check for every action — without it, a deposit that isn't
  // `hold_window` and has no outstanding obligations fell through to "Nothing
  // is currently owed to apply against" below, a misleading reason that hid
  // the real one. This read is unlocked and only for the message; the
  // transaction's own `recordDepositMovementTx` calls below stay the actual,
  // locked guard against a status that changed between here and there.
  if (dep.status !== "hold_window") {
    throw new ValidationError(`This deposit is already ${dep.status}`);
  }
  const partyId = dep.partyType === "customer" ? dep.partyCustomerId : dep.partyDriverId;
  if (partyId === null) throw new NotFoundError("No such deposit in this business");

  const lastResult = await writer.transaction(async (tx) => {
    // GAP-235: locked before the balance is read, so `remaining` below is
    // spent from a figure no concurrent movement can change under it.
    await findDepositForBusiness(tx, input.businessId, input.depositId, true);
    const heldBefore = await sumDepositMovements(tx, input.depositId);
    if (heldBefore <= 0n) {
      throw new ValidationError("Nothing is held on this deposit to apply");
    }

    const unpaidObligations = await findOutstandingObligationsForParty(
      tx,
      input.businessId,
      dep.partyType,
      partyId,
      "owed_to_us",
      true,
    );

    let remaining = heldBefore;
    let firstId: string | undefined;
    let last: Awaited<ReturnType<typeof recordDepositMovementTx>> | undefined;
    for (const ob of unpaidObligations) {
      if (remaining <= 0n) break;
      // GAP-203/H-1/D2: a written-off portion is never collectible.
      const outstanding = stillOwed(ob);
      if (outstanding <= 0n) continue;

      const take = (remaining < outstanding ? remaining : outstanding) as Minor;
      const movement = await recordDepositMovementTx(
        tx,
        {
          businessId: input.businessId,
          depositId: input.depositId,
          movementType: "applied",
          amountMinor: take,
          occurredOn: input.occurredOn,
          obligationId: ob.id,
          userId: input.userId,
          via: "release",
          ...(firstId !== undefined ? { appliedWithId: firstId } : {}),
          ...(firstId === undefined && input.requestKey !== undefined
            ? { requestKey: input.requestKey }
            : {}),
        },
        ["hold_window"],
      );
      firstId ??= movement.movementId;
      last = movement;
      remaining -= take;
    }
    return last;
  });

  if (lastResult === undefined) {
    throw new ValidationError("Nothing is currently owed for this deposit to apply against");
  }
  return {
    depositId: input.depositId,
    status: lastResult.deposit.status,
    heldMinor: lastResult.heldMinor,
  };
}

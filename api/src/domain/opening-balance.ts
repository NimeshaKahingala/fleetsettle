import { format, newId, type BusinessDate, type Minor } from "@fleetsettle/shared";
import type { Tx, Writer } from "../db/client.js";
import { isPeriodClosedViolation, isUniqueViolation } from "../db/pg-error.js";
import { findFirstPeriodStatus, resolvePeriodLinkage } from "../queries/accounting-period.js";
import { lockCustomersForShare } from "../queries/customer.js";
import { lockDriversForShare } from "../queries/driver.js";
import {
  findDepositForBusiness,
  findDepositMovementAmount,
  insertAdvances,
  insertDepositMovement,
  insertDepositMovements,
  insertDeposits,
  listDepositMovementsForDeposit,
  sumDepositMovements,
  updateDepositStatus,
  voidAdvanceById,
  type NewAdvance,
  type NewDeposit,
  type NewDepositMovement,
} from "../queries/driver-money.js";
import {
  insertObligations,
  voidObligationById,
  type NewObligation,
} from "../queries/obligation.js";
import { insertPayments, markPaymentReversed, type NewPayment } from "../queries/payment.js";
import {
  DriverAlreadyHoldingDepositError,
  NotFoundError,
  OpeningBalanceLockedError,
  PartyArchivedError,
  PeriodClosedError,
  VoidBlockedError,
} from "../errors/app-error.js";
import {
  findActivePostingsForBatch,
  findBatchForBusiness,
  findEntriesForBatch,
  insertBatch,
  insertEntries,
  insertPostings,
  markBatchCommitted,
  markPostingsReversed,
  updateBatchGoLiveDate,
  voidEntriesForBatch,
  type NewOpeningBalanceEntry,
  type NewOpeningBalancePosting,
  type OpeningBalanceEntryRow,
} from "../queries/opening-balance.js";

export interface OpeningBalanceEntryInput {
  kind:
    | "customer_due"
    | "driver_arrears"
    | "owed_to_driver"
    | "deposit_held"
    | "advance_outstanding"
    | "cash_held";
  partyCustomerId?: string;
  partyDriverId?: string;
  partyUserId?: string;
  vehicleId?: string;
  amountMinor: Minor;
  originalDueDate?: BusinessDate;
}

export interface SaveOpeningBalanceInput {
  businessId: string;
  goLiveDate: BusinessDate;
  entries: OpeningBalanceEntryInput[];
  actorUserId: string;
}

export interface SavedOpeningBalance {
  batchId: string;
  goLiveDate: string;
  status: "draft" | "committed";
  committedAt: string | null;
  entries: OpeningBalanceEntryRow[];
}

/**
 * GAP-103: the write half `commitOpeningBalance` never had. One entry
 * becomes one row in whichever real table its report already reads —
 * `obligation` for the three balance kinds that already are a receivable
 * or payable, `deposit`/`deposit_movement` for `deposit_held`, `advance`
 * for `advance_outstanding`, and a `payment` for `cash_held` (queries/
 * reports.ts's `listPartnerCashPositions` already derives a partner's
 * held cash as `received − banked − advanced`; an opening float is just a
 * starting `received` with no allocation, the same shape a real surplus
 * payment already leaves). `opening_balance_posting` (migration 0014)
 * records which row each entry produced, so a correction (below) can find
 * and reverse exactly those rows without touching anything else.
 *
 * One `resolvePeriodLinkage` call for the whole batch, not one per entry —
 * every entry belongs to the same go-live date, so they all post to the
 * same period. `goLiveDate`, not each entry's own `originalDueDate`,
 * decides which period receives the posting (W-35): a due date the
 * business remembers from before it existed cannot itself have an
 * `accounting_period` row, only the period open when the business actually
 * started using this ledger can.
 */
async function materializeOpeningBalanceEntries(
  tx: Tx,
  businessId: string,
  batchId: string,
  entries: OpeningBalanceEntryRow[],
  goLiveDate: string,
): Promise<void> {
  if (entries.length === 0) return;

  const linkage = await resolvePeriodLinkage(tx, businessId, goLiveDate);
  if (!linkage) throw new PeriodClosedError("No accounting period covers this business date yet");
  const periodFields = {
    postedPeriodId: linkage.postedPeriodId,
    ...(linkage.belongsToPeriodId !== null ? { belongsToPeriodId: linkage.belongsToPeriodId } : {}),
  };

  const obligationRows: NewObligation[] = [];
  const advanceRows: NewAdvance[] = [];
  const paymentRows: NewPayment[] = [];
  const depositRows: NewDeposit[] = [];
  const depositMovementRows: NewDepositMovement[] = [];
  const postings: NewOpeningBalancePosting[] = [];

  for (const entry of entries) {
    const dueOn = entry.originalDueDate ?? goLiveDate;
    const vehicleField = entry.vehicleId !== null ? { vehicleId: entry.vehicleId } : {};

    switch (entry.kind) {
      case "customer_due":
      case "driver_arrears":
      case "owed_to_driver": {
        const id = newId();
        const isCustomer = entry.kind === "customer_due";
        let partyField: { partyCustomerId: string } | { partyDriverId: string };
        if (isCustomer) {
          // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- the wire schema's discriminated union guarantees this party for this kind
          partyField = { partyCustomerId: entry.partyCustomerId! };
        } else {
          // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- the wire schema's discriminated union guarantees this party for this kind
          partyField = { partyDriverId: entry.partyDriverId! };
        }
        obligationRows.push({
          id,
          businessId,
          direction: entry.kind === "owed_to_driver" ? "owed_by_us" : "owed_to_us",
          partyType: isCustomer ? "customer" : "driver",
          ...partyField,
          kind: "opening_balance",
          sourceType: "opening_balance_entry",
          sourceId: entry.id,
          ...vehicleField,
          amountMinor: entry.amountMinor,
          settledMinor: 0n,
          waivedMinor: 0n,
          dueOn,
          effectiveDueOn: dueOn,
          status: "pending",
          ...periodFields,
        });
        postings.push({
          id: newId(),
          businessId,
          batchId,
          entryKind: entry.kind,
          targetTable: "obligation",
          targetId: id,
        });
        break;
      }
      case "deposit_held": {
        const depositId = newId();
        const movementId = newId();
        depositRows.push({
          id: depositId,
          businessId,
          partyType: "driver",
          // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- the wire schema's discriminated union guarantees this party for this kind
          partyDriverId: entry.partyDriverId!,
        });
        depositMovementRows.push({
          id: movementId,
          businessId,
          depositId,
          movementType: "taken",
          amountMinor: entry.amountMinor,
          occurredOn: dueOn,
          reason: "Opening balance",
          ...periodFields,
        });
        postings.push({
          id: newId(),
          businessId,
          batchId,
          entryKind: entry.kind,
          targetTable: "deposit_movement",
          targetId: movementId,
          depositId,
        });
        break;
      }
      case "advance_outstanding": {
        const id = newId();
        advanceRows.push({
          id,
          businessId,
          // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- the wire schema's discriminated union guarantees this party for this kind
          driverId: entry.partyDriverId!,
          amountMinor: entry.amountMinor,
          issuedOn: dueOn,
          ...periodFields,
        });
        postings.push({
          id: newId(),
          businessId,
          batchId,
          entryKind: entry.kind,
          targetTable: "advance",
          targetId: id,
        });
        break;
      }
      case "cash_held": {
        const id = newId();
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- the wire schema's discriminated union guarantees this party for this kind
        const partyUserId = entry.partyUserId!;
        paymentRows.push({
          id,
          businessId,
          direction: "received",
          partyType: "partner",
          partyUserId,
          amountMinor: entry.amountMinor,
          occurredOn: dueOn,
          handledByUserId: partyUserId,
          reference: "Opening balance",
          ...periodFields,
        });
        postings.push({
          id: newId(),
          businessId,
          batchId,
          entryKind: entry.kind,
          targetTable: "payment",
          targetId: id,
        });
        break;
      }
    }
  }

  await insertObligations(tx, obligationRows);
  // M-10, 1 September 2026: the other way into 0038's index, and the one the
  // sibling fix in `reverseOpeningBalancePostings` does not cover. That one
  // handles this batch's *own* earlier deposit; this handles a deposit the
  // driver already had from `takeDriverDeposit` before the opening balance
  // ever named him. Reproduced: take a deposit (201), save a `deposit_held`
  // entry for the same driver (200), confirm → 23505 out of `insertDeposits`,
  // an unhandled 500 on the owner's go-live screen.
  //
  // `takeDriverDeposit` already gives this violation a name; the same name
  // belongs here, for the same reason (CLAUDE.md → Writes: idempotency lives
  // in the constraint, application code only makes it legible). Before 0038
  // this silently produced the two-deposits-one-driver state that migration's
  // own repair exists to undo, so the 409 is the fix, not a regression.
  try {
    await insertDeposits(tx, depositRows);
  } catch (err) {
    if (isUniqueViolation(err, "deposit_one_held_per_driver")) {
      throw new DriverAlreadyHoldingDepositError(
        "This driver already has a deposit held, so it cannot also be entered as an opening balance — remove that entry, or record the difference as a top-up instead",
      );
    }
    throw err;
  }
  await insertDepositMovements(tx, depositMovementRows);
  await insertAdvances(tx, advanceRows);
  await insertPayments(tx, paymentRows);
  await insertPostings(tx, postings);
}

/**
 * The words for an opening-balance correction refused because money was drawn
 * out of the deposit (INV-36), naming each draw so the manager knows what to
 * void. Never an empty "( )": with no draw to name it says so plainly.
 */
function openingDepositDrawnMessage(
  draws: readonly { movementType: string; amountMinor: bigint }[],
): string {
  if (draws.length === 0) {
    return "This opening-balance deposit holds less than its opening amount — check its movements, then correct the opening balance";
  }
  const named = draws
    .map((m) => `${m.movementType} Rs ${format(m.amountMinor as Minor)}`)
    .join(", ");
  return `Money has already been drawn out of this opening-balance deposit (${named}) — void ${draws.length === 1 ? "that movement" : "those movements"} first, then correct the opening balance`;
}

/**
 * F-0.2's own Alternates clause, the write side: a correction made after
 * commit (still before the first period closes — the caller already
 * enforces that) cannot leave the previous commit's rows standing, or a
 * fixed typo would double the figure everywhere it was materialised.
 * `obligation`/`advance` reverse the way every other correction in this
 * codebase does — void by id, respected by every sum that reads them
 * (`sumOutstandingByDirectionForDriver`, `listPartnerCashPositions`'s own
 * `advance` half). `payment` reverses by flipping `status`, which
 * `listPartnerCashPositions` already filters on — never routed through
 * `payment_correction`, which unwinds real allocations this row never has.
 * `deposit_movement` is different, and not for the reason once written
 * here: `sumDepositMovements` (queries/driver-money.ts) does filter
 * `voided_at`, and `voidDepositMovementRow` is a real, working void path
 * used elsewhere. This reversal still writes a real offsetting `refunded`
 * movement rather than voiding the original — because a correction here is
 * not "this entry was wrong," it is "money that genuinely existed is now
 * being handed back," the identical fact a top-up followed by an ordinary
 * refund already represents. Voiding would say the original `taken` never
 * happened; it did, and the deposit's own history should keep saying so.
 */
async function reverseOpeningBalancePostings(
  tx: Tx,
  businessId: string,
  batchId: string,
  priorGoLiveDate: string,
  actorUserId: string,
): Promise<void> {
  const postings = await findActivePostingsForBatch(tx, batchId);
  if (postings.length === 0) return;

  const voidValues = { voidedReason: "Opening balance corrected", voidedBy: actorUserId };
  let depositLinkage: { postedPeriodId: string; belongsToPeriodId: string | null } | undefined;

  for (const posting of postings) {
    switch (posting.targetTable) {
      case "obligation":
        await voidObligationById(tx, businessId, posting.targetId, voidValues);
        break;
      case "advance":
        await voidAdvanceById(tx, posting.targetId, voidValues);
        break;
      case "payment":
        await markPaymentReversed(tx, posting.targetId);
        break;
      case "deposit_movement": {
        if (posting.depositId === null) break;
        // GAP-178/B10: unlike the two paths above, this one writes a movement
        // against a deposit that already existed before this transaction — so
        // it takes the parent lock, in the same order every other writer
        // does. The correction reverses an opening balance while a draw
        // against the same deposit may be in flight.
        const locked = await findDepositForBusiness(tx, businessId, posting.depositId, true);
        // GAP-232 fourth review: the posting's own movement — and whether it
        // is voided — is read *after* the lock, never before. A void takes
        // the same parent lock (`voidDepositMovement`), so once this holds it
        // the voided flag and the balance below come from one settled state;
        // read before it, a void committing in between sent this down the
        // live branch with a zero balance and no draws to name.
        const original = await findDepositMovementAmount(tx, posting.targetId);
        if (original === undefined) break;
        if (original.voided) {
          // GAP-232 third review: the posting's own `taken` was already voided
          // (the driver screen offers Void on it), so there is nothing left
          // to reverse — no refund is written. Refusing here instead (the
          // b721761 behaviour) locked every opening figure behind a refusal
          // that named nothing to void, since a correction reverses the whole
          // batch. If that left the deposit open at Rs 0 it is released:
          // nothing is in it, it holds no liability either way, and leaving
          // it `held` would collide with the replacement deposit this same
          // correction materialises (`deposit_one_held_per_driver`) — the
          // same end the ordinary reversal below gives an emptied opening
          // deposit. A deposit already finished by a later draw keeps that
          // status; one still holding money (a top-up since) stays held.
          const remaining = await sumDepositMovements(tx, posting.depositId);
          if (remaining <= 0n && (locked?.status === "held" || locked?.status === "hold_window")) {
            await updateDepositStatus(tx, posting.depositId, "released");
          }
          break;
        }
        const amount = original.amountMinor;
        // Second-round review of GAP-232 (5): the refund below takes back the
        // original posting's amount. If part of that money has already been
        // applied, refunded, retained or reduced, refunding it again would
        // leave the deposit below zero and overwrite its real final status
        // with `released` — the one way left around GAP-234's rule. Refused,
        // naming the draws (INV-36) in the words as well as the details: void
        // those first if they were the mistake. Opening balances stay
        // correctable until the first period closes, which is long enough for
        // this to happen. With the posting's own movement live (read under the
        // lock above), a shortfall here can only come from live draws, so the
        // list is not expected to be empty — but the words never depend on it.
        const heldNow = await sumDepositMovements(tx, posting.depositId);
        if (heldNow - amount < 0n) {
          const history = await listDepositMovementsForDeposit(tx, businessId, posting.depositId);
          const draws = history.filter(
            (m) =>
              m.voidedAt === null && m.movementType !== "taken" && m.movementType !== "topped_up",
          );
          throw new VoidBlockedError(
            openingDepositDrawnMessage(draws),
            draws.map((m) => ({
              kind: "deposit_movement",
              id: m.id,
              amountMinor: m.amountMinor.toString(),
            })),
          );
        }
        depositLinkage ??= await resolvePeriodLinkage(tx, businessId, priorGoLiveDate);
        if (!depositLinkage) {
          throw new PeriodClosedError("No accounting period covers this business date yet");
        }
        await insertDepositMovement(tx, {
          id: newId(),
          businessId,
          depositId: posting.depositId,
          movementType: "refunded",
          amountMinor: amount,
          occurredOn: priorGoLiveDate,
          reason: "Opening balance corrected",
          postedPeriodId: depositLinkage.postedPeriodId,
          ...(depositLinkage.belongsToPeriodId !== null
            ? { belongsToPeriodId: depositLinkage.belongsToPeriodId }
            : {}),
        });
        // M-10 follow-up, 1 September 2026: move the deposit off `held` once
        // the refund above has actually emptied it.
        //
        // This is what migration 0038 was repairing the absence of.
        // `insertDepositMovement` is the query layer; only
        // `recordDepositMovementTx`'s `depositStatusFor` (GAP-232: the draw
        // that empties a deposit sets its final status — a refund gives
        // `released`) maintains the status, and this path does not go through it. So a
        // correction left the old deposit fully refunded but still `held`,
        // `materializeOpeningBalanceEntries` then inserted a fresh `held`
        // deposit for the same driver, and the driver owned two — which is
        // exactly the shape QA was in: six `deposit_held` postings for one
        // driver off a committed batch, the five reversed ones all stuck at
        // `held`. Not test-data residue, ordinary use of "correct a
        // committed opening balance" five times.
        //
        // Without it, 0038's unique index turns that sixth correction into an
        // unhandled 23505 — a 500 on a flow that used to work. The constraint
        // and the writer that has to respect it ship together.
        //
        // Conditional, not unconditional (Copilot's review of this PR, and it
        // was right): the refund covers `findDepositMovementAmount`, the
        // *original posting's* amount, not the deposit's current balance. A
        // deposit taken at 20,000 through the opening balance and later topped
        // up by 10,000 still holds 10,000 after this refund. `sumDepositsHeld`
        // filters `status IN ('held','hold_window')`, so releasing it there
        // would drop real money out of the cash position and
        // `recordDepositMovement` would then refuse to touch it at all —
        // a silent understatement, the one failure mode this system exists to
        // prevent.
        //
        // A deposit still holding something therefore stays `held`, and the
        // correction is then refused by the sibling guard below with
        // DRIVER_ALREADY_HOLDING_DEPOSIT rather than going through. That is
        // the honest outcome: the money in that deposit is real, so silently
        // hiding it or silently stacking a second deposit beside it are both
        // worse than telling the owner to record the difference as a top-up.
        const remainingMinor = await sumDepositMovements(tx, posting.depositId);
        if (remainingMinor <= 0n) {
          await updateDepositStatus(tx, posting.depositId, "released");
        }
        break;
      }
    }
  }

  await markPostingsReversed(tx, batchId);
}

/**
 * GAP-187. `opening_balance_entry` names a party but carries no
 * `posted_period_id` — migration 0031's own drift view structurally
 * cannot see it, so no archive-guard trigger attaches here the way one
 * does on `obligation`/`deposit`/`advance`/`payment`. A *committed*
 * correction is still safe without this: `materializeOpeningBalanceEntries`
 * inserts into exactly those trigger-guarded tables, so an archived party
 * is refused there regardless. What was missing is feedback on an
 * ordinary **draft** save, which writes only `opening_balance_entry` and
 * touches no guarded table at all — a manager could save a draft naming an
 * archived driver and hear nothing until the eventual commit, arbitrarily
 * later, fails with no indication which entry was the problem.
 *
 * `FOR SHARE`, set-based per party type rather than one query per party —
 * see `lockDriversForShare`'s own comment (queries/driver.ts) for the lock
 * strength reasoning. Run inside `saveOpeningBalance`'s own transaction,
 * before any row is written, so a refusal here leaves nothing half-done.
 *
 * Deliberately untested against a real interleaved archive: the existing
 * PARTY_ARCHIVED regression only archives, then saves — a sequence that
 * would also pass against an unlocked `SELECT`, so it does not exercise
 * what `FOR SHARE` itself buys here. A genuine two-connection race test
 * was considered and dropped — this project's shared Neon test branch has
 * documented, recurring connection instability (TRACKER.md), and a
 * timing-dependent test there is a stronger candidate for permanent
 * flakiness than this lock is for going untested. Raised again by PR #188's
 * Copilot review; the reasoning above is unchanged, recorded here rather
 * than re-argued a third time.
 */
async function assertOpeningBalancePartiesNotArchived(
  tx: Tx,
  entries: OpeningBalanceEntryInput[],
): Promise<void> {
  const driverIds = [
    ...new Set(entries.map((e) => e.partyDriverId).filter((id): id is string => id !== undefined)),
  ];
  const customerIds = [
    ...new Set(
      entries.map((e) => e.partyCustomerId).filter((id): id is string => id !== undefined),
    ),
  ];
  // A `string` is a real `voided_at` timestamp; `null` is a live row;
  // `undefined` is "no such row", which is not this check's job to flag —
  // the handler has already proven every party named here belongs to this
  // business (this function's own doc comment).
  const [driverVoidedAt, customerVoidedAt] = await Promise.all([
    lockDriversForShare(tx, driverIds),
    lockCustomersForShare(tx, customerIds),
  ]);
  if ([...driverVoidedAt.values()].some((v) => typeof v === "string")) {
    throw new PartyArchivedError();
  }
  if ([...customerVoidedAt.values()].some((v) => typeof v === "string")) {
    throw new PartyArchivedError();
  }
}

/**
 * F-0.2 / UC-09, one transaction: upserts the one-per-business batch (DM
 * §10.6's `business_id UNIQUE`) and fully replaces its entries. A full
 * replace, not incremental CRUD, so "save as a draft, add a vehicle or two,
 * finish the rest later" (the Alternates clause) is just calling this again
 * with the accumulated set. The handler has already confirmed every party
 * an entry names belongs to this business (CLAUDE.md → Tenancy) before this
 * runs.
 *
 * Status is untouched here — `commitOpeningBalance` below is the only thing
 * that flips it — so this same function also serves "correct it after
 * commit, before the first month closes" (the other Alternates clause): no
 * separate code path for a pre- vs. post-commit save. When the batch was
 * already committed, GAP-103's materialisation has to move with the
 * entries — the prior commit's postings are reversed first, the new ones
 * are posted after the replace, all inside this same transaction.
 *
 * P9/F-0.2's own Alternates clause: once the business's first accounting
 * period has closed, this endpoint refuses — the opening figures become an
 * ordinary adjustment like any other from that point on, never a batch
 * this call can still rewrite wholesale. P2 left this unenforced because no
 * business could reach a closed first period yet; P9's period close is what
 * makes it reachable.
 */
export async function saveOpeningBalance(
  writer: Writer,
  input: SaveOpeningBalanceInput,
): Promise<SavedOpeningBalance> {
  return await writer.transaction(async (tx) => {
    const firstPeriod = await findFirstPeriodStatus(tx, input.businessId);
    if (firstPeriod?.status === "closed") throw new OpeningBalanceLockedError();
    await assertOpeningBalancePartiesNotArchived(tx, input.entries);

    const existing = await findBatchForBusiness(tx, input.businessId);
    const batchId = existing?.id ?? newId();
    const wasCommitted = existing !== undefined && existing.status === "committed";

    try {
      if (existing !== undefined && wasCommitted) {
        await reverseOpeningBalancePostings(
          tx,
          input.businessId,
          batchId,
          existing.goLiveDate,
          input.actorUserId,
        );
      }

      if (existing) {
        await updateBatchGoLiveDate(tx, batchId, input.goLiveDate);
      } else {
        await insertBatch(tx, {
          id: batchId,
          businessId: input.businessId,
          goLiveDate: input.goLiveDate,
        });
      }

      await voidEntriesForBatch(tx, batchId, input.actorUserId);

      const rows: NewOpeningBalanceEntry[] = input.entries.map((entry) => ({
        id: newId(),
        batchId,
        kind: entry.kind,
        ...(entry.partyCustomerId !== undefined ? { partyCustomerId: entry.partyCustomerId } : {}),
        ...(entry.partyDriverId !== undefined ? { partyDriverId: entry.partyDriverId } : {}),
        ...(entry.partyUserId !== undefined ? { partyUserId: entry.partyUserId } : {}),
        ...(entry.vehicleId !== undefined ? { vehicleId: entry.vehicleId } : {}),
        amountMinor: entry.amountMinor,
        ...(entry.originalDueDate !== undefined ? { originalDueDate: entry.originalDueDate } : {}),
      }));
      await insertEntries(tx, rows);

      const entries: OpeningBalanceEntryRow[] = rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        partyCustomerId: row.partyCustomerId ?? null,
        partyDriverId: row.partyDriverId ?? null,
        partyUserId: row.partyUserId ?? null,
        vehicleId: row.vehicleId ?? null,
        amountMinor: row.amountMinor,
        originalDueDate: row.originalDueDate ?? null,
      }));

      if (wasCommitted) {
        await materializeOpeningBalanceEntries(
          tx,
          input.businessId,
          batchId,
          entries,
          input.goLiveDate,
        );
      }

      return {
        batchId,
        goLiveDate: input.goLiveDate,
        status: existing?.status ?? "draft",
        committedAt: existing?.committedAt ?? null,
        entries,
      };
    } catch (err) {
      if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
      throw err;
    }
  });
}

/**
 * F-0.2's "Confirm" step. 404 if nothing was ever saved — there is nothing
 * to confirm yet. Idempotent on the fact that matters: a batch already
 * carrying active postings never materialises twice, so a client retry of
 * "Confirm" (a flaky connection, a double tap) stays a no-op, never a
 * failure (CLAUDE.md → Writes) and never a doubled opening balance.
 *
 * **GAP-109**: that idempotency check used to be `status === 'draft'`
 * alone, which is a different fact — `commitOpeningBalance` shipped
 * (GAP-103/F3, 11 Aug 2026) with a data model where "committed" and
 * "materialised" were assumed to always agree, and for every batch
 * committed *after* that date they do. Every batch committed *before* it
 * has `status: 'committed'` with zero rows in `opening_balance_posting` —
 * the write half F3 added never ran for them — and the old check treated
 * that as "nothing to do" forever. **The real idempotency signal is
 * whether this batch has any active posting, not what its status column
 * says**: zero postings on a non-empty batch means the one write this
 * function exists to make has never actually happened, committed or not,
 * and a client re-confirming (GAP-110 is what makes that reachable at
 * 360×640) is the one path that fixes it — no backfill migration, no
 * write outside a normal user action, and it can never double-materialise
 * a batch that already has postings.
 */
export async function commitOpeningBalance(
  writer: Writer,
  businessId: string,
): Promise<SavedOpeningBalance> {
  return await writer.transaction(async (tx) => {
    const existing = await findBatchForBusiness(tx, businessId);
    if (!existing) throw new NotFoundError("No opening balance batch has been saved yet");

    const entries = await findEntriesForBatch(tx, existing.id);
    const activePostings = await findActivePostingsForBatch(tx, existing.id);

    if (existing.status === "draft" || activePostings.length === 0) {
      try {
        if (existing.status === "draft") await markBatchCommitted(tx, existing.id);
        await materializeOpeningBalanceEntries(
          tx,
          businessId,
          existing.id,
          entries,
          existing.goLiveDate,
        );
      } catch (err) {
        if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
        throw err;
      }
    }

    const committed =
      existing.status === "committed" ? existing : await findBatchForBusiness(tx, businessId);
    return {
      batchId: existing.id,
      goLiveDate: existing.goLiveDate,
      status: "committed",
      committedAt: committed?.committedAt ?? null,
      entries,
    };
  });
}

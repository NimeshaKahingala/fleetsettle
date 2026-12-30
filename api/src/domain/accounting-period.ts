import { addDays, monthEnd, newId, type BusinessDate } from "@fleetsettle/shared";
import type { Reader, Tx, Writer } from "../db/client.js";
import { NotFoundError, PeriodNotOpenError } from "../errors/app-error.js";
import {
  buildCloseChecklist,
  closePeriodRow,
  findOpenPeriodRow,
  openSuccessorPeriod,
  type CloseChecklist,
} from "../queries/accounting-period.js";
import {
  countDaysWithoutCard,
  fillDayCardsForBusiness,
  fillMissingDayCards,
} from "./day-card-generation.js";
import { generateManagementFeeObligationsTx } from "./management-fee.js";

type ReadDb = Reader | Writer | Tx;

export interface AccountingPeriodSummary {
  id: string;
  periodStart: string;
  periodEnd: string;
}

/**
 * GAP-276: the checklist, with "days not yet confirmed" counting the days that
 * have no card as well as the open cards. Cards are made before this is read,
 * so what is added here is only what none was made for: making it failed, its
 * card stays voided, no amount covers it, or its driver or vehicle is archived.
 * Never nothing waiting when something is (W-56).
 */
async function readCloseChecklist(
  db: ReadDb,
  businessId: string,
  open: AccountingPeriodSummary,
  today: BusinessDate,
): Promise<CloseChecklist> {
  const [checklist, without] = await Promise.all([
    buildCloseChecklist(db, businessId, open.id, open.periodEnd),
    countDaysWithoutCard(db, businessId, open, today, { withArchived: true }),
  ]);
  return {
    ...checklist,
    unconfirmedDays: checklist.unconfirmedDays + without.needsCard + without.voidedCardOnly,
  };
}

/** F-9.1 step 1's own preview — the same checklist the close response returns, available beforehand so a business can review before committing to close. */
export async function getCloseChecklist(
  reader: Reader,
  writer: Writer,
  businessId: string,
  today: BusinessDate,
): Promise<{ period: AccountingPeriodSummary; checklist: CloseChecklist }> {
  const open = await findOpenPeriodRow(reader, businessId);
  if (!open) throw new NotFoundError("No open accounting period for this business");

  await fillMissingDayCards(reader, writer, businessId, today);
  const checklist = await readCloseChecklist(reader, businessId, open, today);
  return { period: open, checklist };
}

export interface CloseAccountingPeriodInput {
  businessId: string;
  userId: string;
  /**
   * GAP-275: the id of the period the screen is closing — the one it showed
   * the owner, read from the same `getCloseChecklist` response. The close
   * refuses unless this is still the business's open period, so a double-tap
   * or a retry after a lost reply can never close the successor month that the
   * first close opened.
   */
  periodId: string;
  /** Injected — `businessToday()` belongs to the handler (IG §4.5). */
  today: BusinessDate;
}

export interface ClosedAccountingPeriod {
  closedPeriod: AccountingPeriodSummary;
  newPeriod: AccountingPeriodSummary;
  checklist: CloseChecklist;
}

/**
 * F-9.1/UC-98, one transaction: closes the currently open period and opens
 * its successor in the same breath (DM §3.1) — a close with no successor
 * stops every later money write dead (`posted_period_id NOT NULL`
 * everywhere), and it is also where a late fact (W-35) has somewhere to post.
 *
 * The checklist is read inside the same transaction and returned alongside
 * the close, but never blocks it (U-7) — there is no invariant here a close
 * could violate that the schema does not already refuse structurally:
 * "cannot close while an earlier period is open" falls out of
 * `one_open_period`'s unique index, since there is only ever one open period
 * to begin with.
 *
 * GAP-276: day cards are made on either side of that transaction, never inside
 * it. The closing month's go first, because once it is closed they could no
 * longer be written into it (INV-10); the new month's follow, having had no
 * open month to post to until now. A card that cannot be made does not stop or
 * undo the close: it is logged, and the checklist counts its day.
 */
export async function closeAccountingPeriod(
  writer: Writer,
  input: CloseAccountingPeriodInput,
): Promise<ClosedAccountingPeriod> {
  const closing = await findOpenPeriodRow(writer, input.businessId);
  if (closing?.id === input.periodId) {
    await fillDayCardsForBusiness(writer, input.businessId, closing, input.today);
  }
  const closed = await closePeriodAndOpenNext(writer, input);
  await fillDayCardsForBusiness(writer, input.businessId, closed.newPeriod, input.today);
  return closed;
}

async function closePeriodAndOpenNext(
  writer: Writer,
  input: CloseAccountingPeriodInput,
): Promise<ClosedAccountingPeriod> {
  return await writer.transaction(async (tx) => {
    const open = await findOpenPeriodRow(tx, input.businessId);
    if (!open) throw new NotFoundError("No open accounting period for this business");

    // GAP-275: the close must name the month it means. If the open period is
    // not the one the screen named, refuse — never close whichever month
    // happens to be open now. This is the whole fix: a second tap, or a retry
    // after the first close's reply was lost, names the period that first
    // close *already* closed; by now its successor is the open one, so this
    // mismatch fires and the successor is left untouched. It is an identity
    // guard on the close action, not a re-implementation of the period-open
    // trigger (which guards money writes, not this UPDATE), so it rightly
    // lives here rather than being left to a catch. `closePeriodRow` below is
    // still the real serialization point for a *concurrent* second close
    // (both name the same, still-open period and race its conditional UPDATE).
    if (open.id !== input.periodId) {
      throw new PeriodNotOpenError();
    }

    const checklist = await readCloseChecklist(tx, input.businessId, open, input.today);

    const closed = await closePeriodRow(tx, open.id, input.userId);
    if (!closed) throw new NotFoundError("No open accounting period for this business");

    const newPeriodId = newId();
    const newPeriodStart = addDays(closed.periodEnd as BusinessDate, 1);
    const newPeriodEnd = monthEnd(newPeriodStart);
    await openSuccessorPeriod(tx, {
      id: newPeriodId,
      businessId: input.businessId,
      periodStart: newPeriodStart,
      periodEnd: newPeriodEnd,
    });

    // A10a/GAP-39/W-53: the new period's own management-fee obligations,
    // generated here for immediacy rather than waiting for the next cron
    // tick — `generate-management-fee` (scheduled.ts) is what catches up a
    // period that opened some other way (or an agreement granted mid-period).
    await generateManagementFeeObligationsTx(tx, {
      businessId: input.businessId,
      periodId: newPeriodId,
      periodStart: newPeriodStart,
    });

    return {
      closedPeriod: { id: open.id, periodStart: open.periodStart, periodEnd: closed.periodEnd },
      newPeriod: { id: newPeriodId, periodStart: newPeriodStart, periodEnd: newPeriodEnd },
      checklist,
    };
  });
}

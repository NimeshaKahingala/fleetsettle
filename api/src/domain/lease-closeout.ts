import type { BusinessDate } from "@fleetsettle/shared";
import type { Tx } from "../db/client.js";
import { isPeriodClosedViolation } from "../db/pg-error.js";
import { PeriodClosedError } from "../errors/app-error.js";
import { releaseDailyLeaseAllocationsAfter } from "../queries/dailyLease.js";
import { voidFutureOpenDayRecordsForLease } from "../queries/day-record.js";

/**
 * GAP-118: a daily lease now ends on `lastDay`, so the days after it are no
 * longer reserved in its name and their unrecorded cards are voided. Shared by
 * every way a lease ends early: the driver changed, the lease ended (F-4.8),
 * the vehicle moved to another arrangement.
 *
 * A month can be closed with cards nobody recorded (F-9.1), and a void is a
 * reversal the period trigger refuses there (0008). The refusal undoes the
 * whole change. It is caught here and not looked for beforehand: the trigger
 * is the one place that rule lives (CLAUDE.md, Writes).
 */
export async function freeLeaseDaysAfter(
  tx: Tx,
  dailyLeaseId: string,
  lastDay: BusinessDate,
  reason: string,
  userId: string,
): Promise<void> {
  await releaseDailyLeaseAllocationsAfter(tx, dailyLeaseId, lastDay, reason, userId);
  try {
    await voidFutureOpenDayRecordsForLease(tx, dailyLeaseId, lastDay, reason, userId);
  } catch (err) {
    if (!isPeriodClosedViolation(err)) throw err;
    throw new PeriodClosedError(
      "That date reaches back into a month that is already closed and still has days nobody recorded. Nothing was changed. Choose a later date",
    );
  }
}

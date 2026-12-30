import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { Reader, Tx, Writer } from "../db/client.js";
import { adjustment } from "../db/schema.js";

type WriteDb = Writer | Tx;
type ReadDb = Reader | Writer | Tx;

/** GAP-279: the date an adjustment was sent with, if it was; the row always has one. */
export interface AdjustmentRequestDetails {
  occurredOn?: string;
}

export interface NewAdjustment {
  id: string;
  businessId: string;
  obligationId: string;
  adjustmentType: string;
  amountMinor: bigint;
  sign: -1 | 1;
  reason?: string;
  occurredOn: string; // GAP-73, migration 0017
  postedPeriodId: string;
  belongsToPeriodId?: string;
  createdBy?: string;
  replacesId?: string;
  /** GAP-279: marks a repeat of the same entry, migration 0049. Absent on every row the server writes for itself. */
  requestKey?: string;
  requestDetails?: AdjustmentRequestDetails;
}

/** DM §10.3. Never a deletion — a waiver is a recorded adjustment (UC-15). */
export async function insertAdjustment(db: WriteDb, values: NewAdjustment): Promise<void> {
  await db.insert(adjustment).values(values);
}

export interface AdjustmentRow {
  id: string;
  obligationId: string;
  adjustmentType: string;
  amountMinor: bigint;
  sign: -1 | 1;
  reason: string | null;
  occurredOn: string;
  voidedAt: string | null;
  voidedReason: string | null;
  replacesId: string | null;
}

const ADJUSTMENT_COLUMNS = {
  id: adjustment.id,
  obligationId: adjustment.obligationId,
  adjustmentType: adjustment.adjustmentType,
  amountMinor: adjustment.amountMinor,
  sign: adjustment.sign,
  reason: adjustment.reason,
  occurredOn: adjustment.occurredOn,
  voidedAt: adjustment.voidedAt,
  voidedReason: adjustment.voidedReason,
  replacesId: adjustment.replacesId,
};

/** GAP-12/W-61/INV-36 §3.1. Scoped by `businessId` — the same tenancy shape every P2+ read gets. */
export async function findAdjustmentForBusiness(
  db: ReadDb,
  businessId: string,
  adjustmentId: string,
): Promise<AdjustmentRow | undefined> {
  const rows = await db
    .select(ADJUSTMENT_COLUMNS)
    .from(adjustment)
    .where(and(eq(adjustment.id, adjustmentId), eq(adjustment.businessId, businessId)))
    .limit(1);
  return rows[0] as AdjustmentRow | undefined;
}

/** GAP-279: the adjustment a repeated request already recorded. */
export async function findAdjustmentByRequestKey(
  db: ReadDb,
  businessId: string,
  requestKey: string,
): Promise<(AdjustmentRow & { requestDetails: AdjustmentRequestDetails | null }) | undefined> {
  const rows = await db
    .select({ ...ADJUSTMENT_COLUMNS, requestDetails: adjustment.requestDetails })
    .from(adjustment)
    .where(and(eq(adjustment.businessId, businessId), eq(adjustment.requestKey, requestKey)))
    .limit(1);
  return rows[0] as
    (AdjustmentRow & { requestDetails: AdjustmentRequestDetails | null }) | undefined;
}

/** GAP-147: every adjustment ever recorded against one obligation, newest first — the read a manager needs to find one to void, `dailyOperations` matching `voidAdjustmentHandler` (the same gate regardless of adjustment type, including an above-threshold waiver — void never re-escalates the way create does). */
export async function listAdjustmentsForObligation(
  db: ReadDb,
  businessId: string,
  obligationId: string,
): Promise<AdjustmentRow[]> {
  const rows = await db
    .select(ADJUSTMENT_COLUMNS)
    .from(adjustment)
    .where(and(eq(adjustment.businessId, businessId), eq(adjustment.obligationId, obligationId)))
    .orderBy(desc(adjustment.occurredOn), desc(adjustment.id));
  return rows as AdjustmentRow[];
}

/** GAP-12/W-61/INV-36 §3.1: void, never delete — the `voidExpense` shape, `WHERE … voided_at IS NULL` so a losing race is a no-op rather than a clobber. */
export async function voidAdjustmentRow(
  db: WriteDb,
  adjustmentId: string,
  values: { voidedReason: string; voidedBy: string },
): Promise<{ voidedAt: string } | undefined> {
  const rows = await db
    .update(adjustment)
    .set({ voidedAt: sql`now()`, voidedReason: values.voidedReason, voidedBy: values.voidedBy })
    .where(and(eq(adjustment.id, adjustmentId), isNull(adjustment.voidedAt)))
    .returning({ voidedAt: adjustment.voidedAt });
  return rows[0] as { voidedAt: string } | undefined;
}

import { and, eq } from "drizzle-orm";
import type { Reader, Tx, Writer } from "../db/client.js";
import { paymentCorrection } from "../db/schema.js";

type WriteDb = Writer | Tx;
type ReadDb = Reader | Writer | Tx;

export interface NewPaymentCorrection {
  id: string;
  businessId: string;
  paymentId: string;
  differenceMinor: bigint;
  bearer: "back_to_arrears" | "absorbed_loss";
  reason: string;
  correctedOn: string;
  postedPeriodId: string;
  belongsToPeriodId?: string;
  createdBy?: string;
  /** GAP-279: marks a repeat of the same entry, migration 0049. Absent on every row the server writes for itself. */
  requestKey?: string;
}

/** UC-93/W-36/W-37, INV-21: the recorded reason and decision behind a payment correction — `payment.amount_minor`/`status` carry the actual change (`updatePaymentAfterCorrection`), this row is why. */
export async function insertPaymentCorrection(
  db: WriteDb,
  values: NewPaymentCorrection,
): Promise<void> {
  await db.insert(paymentCorrection).values(values);
}

export interface PaymentCorrectionByRequestKeyRow {
  id: string;
  paymentId: string;
  differenceMinor: bigint;
  bearer: "back_to_arrears" | "absorbed_loss";
  reason: string;
  correctedOn: string;
}

/** GAP-279: the correction a repeated request already recorded. */
export async function findPaymentCorrectionByRequestKey(
  db: ReadDb,
  businessId: string,
  requestKey: string,
): Promise<PaymentCorrectionByRequestKeyRow | undefined> {
  const rows = await db
    .select({
      id: paymentCorrection.id,
      paymentId: paymentCorrection.paymentId,
      differenceMinor: paymentCorrection.differenceMinor,
      bearer: paymentCorrection.bearer,
      reason: paymentCorrection.reason,
      correctedOn: paymentCorrection.correctedOn,
    })
    .from(paymentCorrection)
    .where(
      and(
        eq(paymentCorrection.businessId, businessId),
        eq(paymentCorrection.requestKey, requestKey),
      ),
    )
    .limit(1);
  return rows[0] as PaymentCorrectionByRequestKeyRow | undefined;
}

import { z } from "zod";
import { businessDateSchema, moneyWireSchema, requestKeySchema, uuidSchema } from "./common.js";
import { odometerSourceSchema } from "./lease-billing.js";

/**
 * F-2.6/UC-16 steps 1–3, one call: "stop the clock," decide the final
 * period's charge, and (optionally) the closing odometer reading —
 * `finalPeriodMode` picks which of the three treatments UC-16's own table
 * describes ("charge the full period" / "charge the days used" / "a figure
 * you agree"), never a fourth invented here.
 */
export const closeLeaseRequestSchema = z
  .object({
    closingDate: businessDateSchema,
    finalPeriodMode: z.enum(["full", "days_used", "agreed"]),
    agreedAmountMinor: moneyWireSchema.optional(),
    note: z.string().trim().max(500).optional(),
    // eslint-disable-next-line no-restricted-syntax -- an odometer figure, not money
    closingOdometerKm: z.number().int().nonnegative().optional(),
    odometerSource: odometerSourceSchema.optional(),
  })
  .refine((v) => v.finalPeriodMode !== "agreed" || v.agreedAmountMinor !== undefined, {
    message: "agreedAmountMinor is required when finalPeriodMode is 'agreed'",
    path: ["agreedAmountMinor"],
  })
  .refine((v) => (v.closingOdometerKm === undefined) === (v.odometerSource === undefined), {
    message: "closingOdometerKm and odometerSource must be given together",
    path: ["odometerSource"],
  });
export type CloseLeaseRequest = z.infer<typeof closeLeaseRequestSchema>;

export const closedLeaseFinalPeriodSchema = z.object({
  billingPeriodId: uuidSchema,
  obligationId: uuidSchema.nullable(),
  periodEnd: z.string(),
  // eslint-disable-next-line no-restricted-syntax -- a day count, not money
  daysCount: z.number().int(),
  // eslint-disable-next-line no-restricted-syntax -- kilometres, not money
  allowanceKm: z.number().int().nullable(),
  amountMinor: z.string(),
});
export type ClosedLeaseFinalPeriodResponse = z.infer<typeof closedLeaseFinalPeriodSchema>;

/** GAP-310: rent already raised for billing periods after the closing date, which nobody owes now. */
export const laterRentNotOwedSchema = z.object({
  // eslint-disable-next-line no-restricted-syntax -- how many periods, not money
  periodCount: z.number().int().positive(),
  amountMinor: z.string(),
});

export const closeLeaseResponseSchema = z.object({
  finalPeriod: closedLeaseFinalPeriodSchema,
  /** Each of these is left out when there was none, which is the ordinary close. */
  laterRentNotOwed: laterRentNotOwedSchema.optional(),
  /** Credit of theirs that went to dues they still owed, on this rental or another. */
  creditUsedMinor: z.string().optional(),
  /** Paid beyond everything they owe now, of what this close gave back. Their credit (F-2.2). */
  keptAsCreditMinor: z.string().optional(),
  /** Taken from a deposit for those later periods, and held again. */
  depositPutBackMinor: z.string().optional(),
  /** Already recorded as a loss on those later periods, and still is. Never one figure (W-28). */
  laterRentWrittenOffMinor: z.string().optional(),
  /** Settled by a payment since corrected as a loss taken (W-37), and left so. */
  laterRentLostMinor: z.string().optional(),
});
export type CloseLeaseResponse = z.infer<typeof closeLeaseResponseSchema>;

/** F-2.6 step 4/INV-18: one list, oldest-due first — "unpaid dues," "this period's amount" and "excess mileage" are all the same shape of fact (an unsettled `owed_to_us` obligation), never three separately assembled ones. */
export const closureUnpaidObligationSchema = z.object({
  id: uuidSchema,
  kind: z.string(),
  dueOn: z.string(),
  amountMinor: z.string(),
  settledMinor: z.string(),
  waivedMinor: z.string(),
  /** GAP-263: without it a part-written-off due shows more than is still owed, on the screen that decides a deposit release. */
  writtenOffMinor: z.string(),
});
export type ClosureUnpaidObligation = z.infer<typeof closureUnpaidObligationSchema>;

export const closureOpenIncidentSchema = z.object({
  id: uuidSchema,
  occurredOn: z.string(),
  status: z.string(),
});
export type ClosureOpenIncident = z.infer<typeof closureOpenIncidentSchema>;

export const leaseClosureSummaryResponseSchema = z.object({
  unpaidObligations: z.array(closureUnpaidObligationSchema),
  totalUnpaidMinor: z.string(),
  openIncidents: z.array(closureOpenIncidentSchema),
});
export type LeaseClosureSummaryResponse = z.infer<typeof leaseClosureSummaryResponseSchema>;

/**
 * F-2.6 step 6/W-29/W-44. GAP-6: "apply" sweeps the held balance against
 * the customer's own outstanding dues, oldest-due-first — no `amountMinor`
 * to give, since it settles as much as it can rather than a manager-chosen
 * figure (that is what "retain" is for).
 */
export const settleLeaseDepositRequestSchema = z
  .object({
    action: z.enum(["refund", "retain", "hold", "apply"]),
    amountMinor: moneyWireSchema.optional(),
    reason: z.string().trim().max(500).optional(),
    occurredOn: businessDateSchema,
    // GAP-279 (migration 0049): see requestKeySchema.
    requestKey: requestKeySchema.optional(),
  })
  .refine((v) => v.action !== "retain" || v.amountMinor !== undefined, {
    message: "amountMinor is required to retain part of a deposit",
    path: ["amountMinor"],
  });
export type SettleLeaseDepositRequest = z.infer<typeof settleLeaseDepositRequestSchema>;

export const settleLeaseDepositResponseSchema = z.object({
  depositId: uuidSchema,
  status: z.enum(["held", "hold_window", "released", "applied", "retained"]),
  heldMinor: z.string(),
  holdReleaseDate: z.string().nullable(),
});
export type SettleLeaseDepositResponse = z.infer<typeof settleLeaseDepositResponseSchema>;

/**
 * Web-P6d: whether this lease has a deposit at all, and its current held
 * balance — F-2.1's own Alternates says "no deposit taken" is normal, so
 * `null` here is a real, common answer, not a missing report (W-56 is about
 * a number that should exist but can't be computed; this is an entity that
 * may genuinely not exist). Closure step 6 needs this to know whether to
 * show a deposit-settlement step at all before it ever calls
 * `settleLeaseDeposit`.
 */
export const leaseDepositResponseSchema = z.object({
  id: uuidSchema,
  status: z.enum(["held", "hold_window", "released", "applied", "retained"]),
  heldMinor: z.string(),
  holdReleaseDate: z.string().nullable(),
});
export type LeaseDepositResponse = z.infer<typeof leaseDepositResponseSchema>;

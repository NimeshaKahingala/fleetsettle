import { z } from "zod";
import { businessDateSchema, moneyWireSchema, uuidSchema } from "./common.js";

/** DM §7's CHECK on `day_record.lost_reason` — `on_charter` is deliberately absent (FL §4.1). */
export const lostReasonSchema = z.enum([
  "breakdown",
  "driver_day_off",
  "driver_ill",
  "public_holiday",
  "no_passengers",
  "other",
]);
export type LostReason = z.infer<typeof lostReasonSchema>;

const confirmDayBase = z.object({
  dailyLeaseId: uuidSchema,
  businessDate: businessDateSchema,
  note: z.string().trim().max(500).optional(),
});

/** F-4.2's one-tap path: earned and received both equal the rate in force — resolved server-side, never sent by the client. */
const paidInFullSchema = confirmDayBase.extend({
  action: z.literal("paid_in_full"),
});

/**
 * F-4.2's "something else": earned and received are separate facts (CLAUDE.md
 * → Money) — a cheap day (`earnedMinor` below the rate) and an unpaid or
 * short-paid day (`receivedMinor` below `earnedMinor`) are two different
 * things and both are entered explicitly, never inferred from one figure.
 */
const somethingElseSchema = confirmDayBase.extend({
  action: z.literal("something_else"),
  earnedMinor: moneyWireSchema,
  receivedMinor: moneyWireSchema,
});

/** F-4.4 / INV-6: `earned = 0`, no configuration can change it. */
const didNotRunSchema = confirmDayBase.extend({
  action: z.literal("did_not_run"),
  lostReason: lostReasonSchema,
});

/**
 * The `refine` for "received cannot exceed earned" runs after the
 * discriminated union so each branch stays a plain `ZodObject` — `discriminatedUnion`
 * inspects the literal `action` key on each member to pick a branch before any
 * validation runs, and a `.refine()`-wrapped member stops being an object
 * schema it can inspect that way.
 */
export const confirmDayRequestSchema = z
  .discriminatedUnion("action", [paidInFullSchema, somethingElseSchema, didNotRunSchema])
  .refine(
    (value) => value.action !== "something_else" || value.receivedMinor <= value.earnedMinor,
    {
      message:
        "receivedMinor cannot exceed earnedMinor — an amount received beyond what was earned today is credit (F-4.5), not part of confirming this day",
      path: ["receivedMinor"],
    },
  );
export type ConfirmDayRequest = z.infer<typeof confirmDayRequestSchema>;

/**
 * F-4.2's response. `receivedMinor` is not a `day_record` column (DM §1.3 —
 * it lives on the day's `obligation.settled_minor`) but is assembled here
 * regardless, since a caller reading this response never needs to know that
 * `earned` and `received` live in two different tables to use them as the
 * two separate facts they are.
 */
export const dayRecordStateSchema = z.enum([
  "open",
  "ran_paid_full",
  "ran_paid_short",
  "ran_unpaid",
  "did_not_run",
  "paused_for_trip",
]);
export type DayRecordState = z.infer<typeof dayRecordStateSchema>;

export const dayRecordResponseSchema = z.object({
  id: z.string().uuid(),
  dailyLeaseId: z.string().uuid(),
  vehicleId: z.string().uuid(),
  driverId: z.string().uuid(),
  businessDate: z.string(),
  state: dayRecordStateSchema,
  earnedMinor: z.string(),
  expectedMinor: z.string(),
  receivedMinor: z.string(),
  lostReason: lostReasonSchema.nullable(),
  note: z.string().nullable(),
});
export type DayRecordResponse = z.infer<typeof dayRecordResponseSchema>;

/**
 * Home item 4 (UI §3.2): days scheduled but never confirmed, strictly
 * before today — today's own card is item 3, and the two never interleave
 * (§3.2: "different questions, mixing them makes both harder to answer").
 * `state: "open"` alone already excludes `paused_for_trip` (FL §4.1's own
 * accept clause) and every terminal state, so there's no separate filter to
 * get wrong.
 */
export const unconfirmedDayRecordRowSchema = z.object({
  id: z.string().uuid(),
  dailyLeaseId: z.string().uuid(),
  vehicleId: z.string().uuid(),
  vehicleRegistration: z.string(),
  driverId: z.string().uuid(),
  driverName: z.string(),
  businessDate: z.string(),
  expectedMinor: z.string(),
});
export type UnconfirmedDayRecordRow = z.infer<typeof unconfirmedDayRecordRowSchema>;

export const unconfirmedDayRecordsResponseSchema = z.array(unconfirmedDayRecordRowSchema);
export type UnconfirmedDayRecordsResponse = z.infer<typeof unconfirmedDayRecordsResponseSchema>;

/**
 * F-4.6/GAP-262: "Confirm all" names the days the person saw, and the server
 * records no other. A list, not a "through" date: a day inside the span that
 * was not on screen (paused for a trip then, waiting again now) must not be
 * recorded either. No amounts: each day's expected amount is the server's.
 */
export const confirmDaysBulkRequestSchema = z.object({
  dates: z.array(businessDateSchema).min(1).max(366),
});
export type ConfirmDaysBulkRequest = z.infer<typeof confirmDaysBulkRequestSchema>;

/**
 * F-4.6/UC-38/GAP-2: the named days that were still waiting, oldest first,
 * each at its own expected amount (§6.5's `paid_in_full`, applied per day). A
 * named day already dealt with is left alone and is not in the answer, unless
 * another request confirmed it while this one ran: it is then as that request
 * recorded it.
 */
export const confirmDaysBulkResponseSchema = z.object({
  confirmed: z.array(dayRecordResponseSchema),
  totalReceivedMinor: z.string(),
});
export type ConfirmDaysBulkResponse = z.infer<typeof confirmDaysBulkResponseSchema>;

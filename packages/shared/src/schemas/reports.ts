import { z } from "zod";
import { accountingPeriodSummarySchema } from "./accounting-period.js";
import { adjustmentTypeSchema } from "./adjustment.js";
import { uuidSchema } from "./common.js";
import { lostReasonSchema } from "./day-record.js";

/** Shared across UC-74/UC-78 — the three party kinds a receivable can be against. */
export const reportPartyTypeSchema = z.enum(["customer", "driver", "partner"]);
export type ReportPartyType = z.infer<typeof reportPartyTypeSchema>;

export const ageingBucketSchema = z.enum(["current", "1-30", "31-60", "61-90", "over-90"]);
export type AgeingBucket = z.infer<typeof ageingBucketSchema>;

/** UC-70/DM §15: one row per vehicle for a given accounting period — "combined" is the caller summing this array, the same pre-computed-lines convention `AllocationPreview` already uses (UI §6). */
export const vehicleMonthOwnerShareSchema = z.object({
  userId: uuidSchema,
  displayName: z.string().nullable(),
  // eslint-disable-next-line no-restricted-syntax -- a basis-point share (INV-16), not money
  shareBp: z.number().int().nonnegative(),
  profitShareMinor: z.string(),
});
export type VehicleMonthOwnerShare = z.infer<typeof vehicleMonthOwnerShareSchema>;

/**
 * GAP-188/F-8.1: one late-posted fact still counted inside `earnedMinor`/
 * `costsMinor` — never a second way of computing the total, only a listing
 * of which of that total's own inputs belongs to an earlier, already-closed
 * period. `belongsToPeriodStart` is always non-null here (unlike the CSV
 * export's `TransactionRow`, which carries the field for every row and
 * leaves it `null` on the ordinary ones) — this array exists only to hold
 * the late ones.
 *
 * GAP-250: the lines of one vehicle, added up per `sign`, are exactly the
 * late part of its `earnedMinor` and `costsMinor`. `amountMinor` is therefore
 * signed: a waived charge is two lines, the charge in full (`"entry"`) and
 * the amount waived as a negative (`"waiver"`). Both carry the charge's `id`,
 * so a list is keyed on `id` and `line` together.
 */
export const lateFactLineSchema = z.object({
  id: uuidSchema,
  line: z.enum(["entry", "waiver"]),
  label: z.string(),
  amountMinor: z.string(),
  sign: z.enum(["earned", "cost"]),
  belongsToPeriodStart: z.string(),
});
export type LateFactLine = z.infer<typeof lateFactLineSchema>;

/**
 * GAP-251: true when the vehicle has no entry, as `data-model.md` §15 defines
 * one, for any date. A hold or a draft lease is not an entry, so a vehicle
 * with only those is still true. A vehicle whose first entry is after the
 * period or window is not flagged: it is not in the list. The three amounts beside a true are "0" only
 * so that a page loaded before this field existed keeps working; a reader
 * shows "not available", never Rs 0 (W-56).
 */
const noEntriesYetSchema = z.boolean();

export const vehicleMonthRowSchema = z.object({
  vehicleId: uuidSchema,
  registration: z.string(),
  earnedMinor: z.string(),
  costsMinor: z.string(),
  profitMinor: z.string(),
  ownerShares: z.array(vehicleMonthOwnerShareSchema),
  // Optional (not `vehicleYearRowSchema`'s shape) so VehicleYearReportScreen
  // can keep reusing VehicleMonthReportScreen's VehicleRow structurally —
  // GAP-188 is UC-70-scoped alone (data-model.md §15's own reasoning).
  lateFacts: z.array(lateFactLineSchema).optional(),
  noEntriesYet: noEntriesYetSchema,
});
export type VehicleMonthRow = z.infer<typeof vehicleMonthRowSchema>;

export const vehicleMonthResponseSchema = z.object({
  period: accountingPeriodSummarySchema,
  vehicles: z.array(vehicleMonthRowSchema),
});
export type VehicleMonthResponse = z.infer<typeof vehicleMonthResponseSchema>;

/**
 * GAP-18/UC-73: "as UC-70, with overheads (UC-66) stated beneath vehicle
 * profit, never spread across it" — one report, not `vehicleMonthResponseSchema`
 * plus a second `overheadsResponseSchema` call composed client-side the way
 * the Review shell's month screen does it. A year rarely lines up with any
 * accounting period, so `overheadsResponseSchema`'s own `periodId`-keyed
 * query has no home here; this carries its own `overheadsMinor` instead.
 * `viewOwnerOnlyReports`: UC-73's own "Sees: owner, owner-manager" line —
 * narrower than `vehicleMonthResponseSchema`'s manager-inclusive audience,
 * so this is a distinct schema rather than a reused one.
 */
export const vehicleYearRowSchema = z.object({
  vehicleId: uuidSchema,
  registration: z.string(),
  earnedMinor: z.string(),
  costsMinor: z.string(),
  profitMinor: z.string(),
  ownerShares: z.array(vehicleMonthOwnerShareSchema),
  noEntriesYet: noEntriesYetSchema,
});
export type VehicleYearRow = z.infer<typeof vehicleYearRowSchema>;

export const vehicleYearResponseSchema = z.object({
  from: z.string(),
  to: z.string(),
  vehicles: z.array(vehicleYearRowSchema),
  overheadsMinor: z.string(),
});
export type VehicleYearResponse = z.infer<typeof vehicleYearResponseSchema>;

/** GAP-41/UC-66/W-32: costs recorded with no vehicle, for one accounting period — a real zero when none were recorded, never `NotAvailable` (W-56 governs an unknown, not an absent one). Reported as its own block beneath vehicle totals, never spread across vehicles. */
export const overheadsResponseSchema = z.object({
  totalMinor: z.string(),
});
export type OverheadsResponse = z.infer<typeof overheadsResponseSchema>;

/** UC-71: ranked by profit; profit-per-km degrades to `null` (and that trip is excluded from a per-km ranking) for any trip with no distance to divide by — an odometer reading missing, or a closing one not above the opening. It is money — whole minor units per kilometre, rounded half-up — so it crosses the wire as a string like every other amount (GAP-249). */
export const rankedTripRowSchema = z.object({
  id: uuidSchema,
  vehicleId: uuidSchema,
  registration: z.string(),
  agreedAmountMinor: z.string(),
  costsMinor: z.string(),
  driverFeeMinor: z.string(),
  profitMinor: z.string(),
  // eslint-disable-next-line no-restricted-syntax -- kilometres, not money
  distanceKm: z.number().nullable(),
  profitPerKmMinor: z.string().nullable(),
});
export type RankedTripRow = z.infer<typeof rankedTripRowSchema>;

export const rankedTripsResponseSchema = z.array(rankedTripRowSchema);
export type RankedTripsResponse = z.infer<typeof rankedTripsResponseSchema>;

/** UC-72: only fuel *you* bought (W-20). `kmPerLitre` needs the previous fill's own odometer reading, so the first fill in any window — or any fill missing a reading — is `null`, never a misleading zero. */
export const fuelEfficiencyPointSchema = z.object({
  spentOn: z.string(),
  amountMinor: z.string(),
  // eslint-disable-next-line no-restricted-syntax -- litres, a fuel volume, not money
  litres: z.number().nullable(),
  // eslint-disable-next-line no-restricted-syntax -- a fuel-efficiency ratio, not money
  kmPerLitre: z.number().nullable(),
});
export type FuelEfficiencyPoint = z.infer<typeof fuelEfficiencyPointSchema>;

export const fuelEfficiencyResponseSchema = z.object({
  vehicleId: uuidSchema,
  points: z.array(fuelEfficiencyPointSchema),
});
export type FuelEfficiencyResponse = z.infer<typeof fuelEfficiencyResponseSchema>;

/** UC-74/DM §15: one row per party, largest outstanding first — `written_off` obligations are already excluded (that's the entire point of writing one off, UC-90). */
export const receivableRowSchema = z.object({
  partyType: reportPartyTypeSchema,
  partyId: uuidSchema,
  partyName: z.string().nullable(),
  outstandingMinor: z.string(),
  oldestDueOn: z.string(),
});
export type ReceivableRow = z.infer<typeof receivableRowSchema>;

export const receivablesResponseSchema = z.array(receivableRowSchema);
export type ReceivablesResponse = z.infer<typeof receivablesResponseSchema>;

/** UC-78/DM §15: the UC-74 list, bucketed by age from each obligation's own `effective_due_on` (UC-37) — never from the calendar, and never one bucket per party's summed balance (DM §15's own stated reason). */
export const ageingRowSchema = z.object({
  partyType: reportPartyTypeSchema,
  partyId: uuidSchema,
  partyName: z.string().nullable(),
  bucket: ageingBucketSchema,
  outstandingMinor: z.string(),
});
export type AgeingRow = z.infer<typeof ageingRowSchema>;

export const ageingResponseSchema = z.array(ageingRowSchema);
export type AgeingResponse = z.infer<typeof ageingResponseSchema>;

/** UC-75/DM §15: what each partner holds, plus deposits held shown *beside* it as a liability — never netted in (§6.13). */
export const partnerCashRowSchema = z.object({
  userId: uuidSchema,
  displayName: z.string().nullable(),
  heldMinor: z.string(),
});
export type PartnerCashRow = z.infer<typeof partnerCashRowSchema>;

/** GAP-70/DM §15: the same `banking_event` rows `partnerCashRowSchema.heldMinor` already subtracts, regrouped by destination so the money is traceable rather than merely absent. `destination` is free text (F-7.4 never asked for an enum). */
export const bankedRowSchema = z.object({
  destination: z.string(),
  heldMinor: z.string(),
});
export type BankedRow = z.infer<typeof bankedRowSchema>;

/** GAP-70/DM §15: the same unsettled-advance rows the held figure already subtracts, regrouped by who is holding the cash. Kept arithmetically consistent with the held figure's own simplification — a `part_settled` advance counts at its full `amount_minor` here too, not netted against `advance_settlement` (DM §15's own stated reason). */
export const driverAdvanceRowSchema = z.object({
  driverId: uuidSchema,
  driverName: z.string().nullable(),
  outstandingMinor: z.string(),
});
export type DriverAdvanceRow = z.infer<typeof driverAdvanceRowSchema>;

export const cashPositionResponseSchema = z.object({
  partners: z.array(partnerCashRowSchema),
  depositsHeldMinor: z.string(),
  banked: z.array(bankedRowSchema),
  driverAdvances: z.array(driverAdvanceRowSchema),
});
export type CashPositionResponse = z.infer<typeof cashPositionResponseSchema>;

/**
 * GAP-186/UC-109, W-70. `cash − deposits held − loan instalments due =
 * distributable`. `loanInstalmentsDueMinor`/`distributableMinor` are both
 * `null` together — not the whole response failing — whenever an open loan
 * has no monthly instalment figure to compute "due" from (W-56: degrades
 * to not available, never a fabricated 0, because someone acts on this by
 * moving money out of the business).
 */
export const distributableCashResponseSchema = z.object({
  cashOnHandMinor: z.string(),
  depositsHeldMinor: z.string(),
  loanInstalmentsDueMinor: z.string().nullable(),
  distributableMinor: z.string().nullable(),
});
export type DistributableCashResponse = z.infer<typeof distributableCashResponseSchema>;

/** UC-76/DM §15: per driver, per weekday — "four days lost" and "four Fridays lost" are different conversations. The denominator is `ran + lost` (`leaseEligible`); off-pattern and charter days never enter it (§1.2). */
export const lostDaysRowSchema = z.object({
  driverId: uuidSchema,
  driverName: z.string().nullable(),
  // eslint-disable-next-line no-restricted-syntax -- a day-of-week index (0=Sunday), not money
  weekday: z.number().int().min(0).max(6),
  // eslint-disable-next-line no-restricted-syntax -- a day count, not money
  lost: z.number().int().nonnegative(),
  // eslint-disable-next-line no-restricted-syntax -- a day count, not money
  ran: z.number().int().nonnegative(),
  // eslint-disable-next-line no-restricted-syntax -- a day count, not money
  leaseEligible: z.number().int().nonnegative(),
  lostValueMinor: z.string(),
});
export type LostDaysRow = z.infer<typeof lostDaysRowSchema>;

/** GAP-71/DM §15: the same rows as `lostDaysRowSchema`, regrouped by calendar month (`to_char(business_date, 'YYYY-MM')`) instead of weekday — UI §11.1's primary form for UC-76 ("column per month"). A driver with no lost days in a given month has no row for it — the correct absence, not a manufactured zero (W-56). */
export const lostDaysMonthRowSchema = z.object({
  driverId: uuidSchema,
  driverName: z.string().nullable(),
  month: z.string(),
  // eslint-disable-next-line no-restricted-syntax -- a day count, not money
  lost: z.number().int().nonnegative(),
  // eslint-disable-next-line no-restricted-syntax -- a day count, not money
  ran: z.number().int().nonnegative(),
  // eslint-disable-next-line no-restricted-syntax -- a day count, not money
  leaseEligible: z.number().int().nonnegative(),
  lostValueMinor: z.string(),
});
export type LostDaysMonthRow = z.infer<typeof lostDaysMonthRowSchema>;

/** GAP-71/DM §15: lost days only, grouped by `lost_reason` — CHECK-constrained non-null whenever a day is lost (§7), so nothing here is ever null by construction. "A bus that breaks down often" and "a driver who takes Fridays off" are different conversations UC-76 asks to keep separate. */
export const lostDaysReasonRowSchema = z.object({
  driverId: uuidSchema,
  driverName: z.string().nullable(),
  reason: lostReasonSchema,
  // eslint-disable-next-line no-restricted-syntax -- a day count, not money
  lost: z.number().int().nonnegative(),
  lostValueMinor: z.string(),
});
export type LostDaysReasonRow = z.infer<typeof lostDaysReasonRowSchema>;

export const lostDaysResponseSchema = z.object({
  byWeekday: z.array(lostDaysRowSchema),
  byMonth: z.array(lostDaysMonthRowSchema),
  byReason: z.array(lostDaysReasonRowSchema),
});
export type LostDaysResponse = z.infer<typeof lostDaysResponseSchema>;

/** GAP-73: `totalMinor` by `adjustment_type` — the real enum, not the sparse free-text `reason` column (UI §11.1's "table by reason" is served by this grouping, `waiver`/`auto_waiver`/`goodwill` being the only three types UC-77's own WHERE clause ever counts as goodwill given). */
export const goodwillByTypeRowSchema = z.object({
  adjustmentType: adjustmentTypeSchema,
  totalMinor: z.string(),
});
export type GoodwillByTypeRow = z.infer<typeof goodwillByTypeRowSchema>;

/** UC-77: every waiver/auto-waiver/goodwill adjustment given in the window — never pooled with a write-off (W-28, reported separately by UC-90/UC-74). */
export const goodwillResponseSchema = z.object({
  totalMinor: z.string(),
  byType: z.array(goodwillByTypeRowSchema),
});
export type GoodwillResponse = z.infer<typeof goodwillResponseSchema>;

/**
 * UC-79: day-based figures for one vehicle in a window — always computable
 * (W-56). `revenuePerAvailableDayMinor` is the "which arrangement earns
 * more" comparison the use case describes — `null`, never a guessed `0`,
 * whenever the window has no available day to divide by (GAP-19).
 */
export const utilisationResponseSchema = z.object({
  vehicleId: uuidSchema,
  from: z.string(),
  to: z.string(),
  // eslint-disable-next-line no-restricted-syntax -- a day count, not money
  earningDays: z.number().int().nonnegative(),
  // eslint-disable-next-line no-restricted-syntax -- a day count, not money
  idleDays: z.number().int().nonnegative(),
  // eslint-disable-next-line no-restricted-syntax -- a day count, not money
  offRoadDays: z.number().int().nonnegative(),
  // eslint-disable-next-line no-restricted-syntax -- a day count, not money
  totalDays: z.number().int().nonnegative(),
  revenuePerAvailableDayMinor: z.string().nullable(),
});
export type UtilisationResponse = z.infer<typeof utilisationResponseSchema>;

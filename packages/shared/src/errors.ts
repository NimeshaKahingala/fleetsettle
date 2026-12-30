/**
 * The Worker's error shape (IG §3.3) and the codes both sides agree on.
 *
 *   { "error": "Trip not found", "code": "NOT_FOUND", "requestId": "…" }
 *
 * This list is cross-cutting only — codes that mean the same thing regardless
 * of which flow hit them. A domain-specific 400/409 (an invariant like INV-1
 * double-booking) gets its own code added here when that phase lands; it is
 * not a free-form string, because the client's handler switches on this type
 * and a typo in a string literal is not a compile error.
 */
export const ERROR_CODES = [
  "VALIDATION_ERROR",
  "MISSING_TOKEN",
  "INVALID_TOKEN",
  "NOT_FOUND",
  "FORBIDDEN_CAPABILITY",
  "PERIOD_CLOSED",
  // GAP-275: the close named a month that is not the one currently open — it
  // has already been closed (a double-tap, or a retry after a lost reply), or
  // it never was open. Distinct from PERIOD_CLOSED (a money write refused by
  // `assert_period_open()`): this is the close action itself refusing to close
  // a month other than the one the screen named, never a silent close of the
  // successor.
  "PERIOD_NOT_OPEN",
  "RATE_LIMITED",
  // Renamed from BUSINESS_ALREADY_EXISTS, Phase 1 (18 Aug 2026): the old
  // name asserted a single-business premise this design retires — see
  // AlreadyAMemberError. Still means "already a member of *this* business"
  // (business_member_active_pair), never "already has a business, full stop".
  "BUSINESS_ALREADY_MEMBER",
  // IG §7.5 step 4b: more than one resolved membership, no X-Business-Id
  // header to select between them.
  "BUSINESS_NOT_SELECTED",
  // Phase 2, platform tier (18 Aug 2026): W-63/W-64/decision 17.
  "REQUEST_ALREADY_PENDING",
  "REQUEST_ALREADY_DECIDED",
  "LAST_PLATFORM_ADMIN_REQUIRED",
  "VEHICLE_ALREADY_EXISTS",
  "VEHICLE_DOUBLE_BOOKED",
  "DAILY_LEASE_OVERLAPS",
  // GAP-278/INV-29: two rentals of one vehicle over the same days.
  "LEASE_OVERLAPS",
  // GAP-278: the database gave up one of two saves that were waiting for each
  // other. Nothing of this one was kept, and the same request can be sent again.
  "TRY_AGAIN",
  "TRIP_ADVANCE_UNSETTLED",
  "OWNERSHIP_SHARES_INVALID",
  // GAP-206/NM-1: a concurrent re-split of the same vehicle's ownership.
  "OWNERSHIP_SHARES_OVERLAP",
  "MANAGEMENT_AGREEMENT_OVERLAPS",
  "INSURANCE_CLAIM_ALREADY_EXISTS",
  "PAYMENT_ALREADY_REVERSED",
  "EXPENSE_ALREADY_VOIDED",
  "OPENING_BALANCE_LOCKED",
  "LAST_OWNER_REQUIRED",
  "INVITE_CODE_INVALID",
  "VEHICLE_ARRANGEMENT_MISMATCH",
  "VEHICLE_ARRANGEMENT_CHANGE_BLOCKED",
  "ATTACHMENT_TOO_LARGE",
  "ATTACHMENT_TYPE_UNSUPPORTED",
  "ATTACHMENT_ALREADY_VOIDED",
  "ATTACHMENT_SUBJECT_UNSUPPORTED",
  "ATTACHMENT_ID_CONFLICT",
  "DAY_RECORD_VOIDED",
  // GAP-262: "Confirm all" named a day that has not ended yet.
  "DAY_NOT_YET_ELIGIBLE",
  // GAP-277: a daily-lease day the vehicle spends on a trip or a rental.
  "DAY_HELD_BY_BOOKING",
  // F-4.7: the vehicle already ran that day under the daily lease before.
  "DAY_ALREADY_RECORDED",
  "PARTY_HAS_OPEN_MONEY",
  "PARTY_ALREADY_ARCHIVED",
  // GAP-178/B13: money inserted against an already-archived party, refused by
  // migration 0031's trigger rather than an application check.
  "PARTY_ARCHIVED",
  // GAP-178/B19: a second live recovery against the same (incident, source).
  "RECOVERY_ALREADY_RECORDED",
  // GAP-204/H-2/D3: a second recordOffRoad call against the same incident
  // while a live credit_days/extend treatment already exists.
  "OFF_ROAD_TREATMENT_ALREADY_RECORDED",
  "CAPITAL_CONTRIBUTION_ALREADY_VOIDED",
  "BANKING_EVENT_ALREADY_VOIDED",
  "PARTNER_PAYOUT_ALREADY_VOIDED",
  // GAP-12/W-61/INV-36: the nine remaining void-cascade tables. One
  // "already voided" code per table (matching Expense/CapitalContribution's
  // own precedent), plus one shared VOID_BLOCKED for every refusal that
  // names a separately-entered child row still standing in the way (§4).
  "ADJUSTMENT_ALREADY_VOIDED",
  "OBLIGATION_ALREADY_VOIDED",
  "DEPOSIT_MOVEMENT_ALREADY_VOIDED",
  "ADVANCE_ALREADY_VOIDED",
  "ADVANCE_SETTLEMENT_ALREADY_VOIDED",
  "WRITE_OFF_ALREADY_VOIDED",
  "WRITE_OFF_RECOVERY_ALREADY_VOIDED",
  "INCIDENT_RECOVERY_ALREADY_VOIDED",
  "OFFSET_RECORD_ALREADY_VOIDED",
  "VOID_BLOCKED",
  // GAP-60/D-16: the replacement writes `replaces_id`, not the void
  // (§4's own rule). Two ways that write can be wrong, shared across all
  // thirteen tables rather than duplicated per table like the codes above,
  // because neither names a table-specific fact the way "already voided"
  // does — both are about the referenced row's own state.
  "REPLACES_TARGET_NOT_VOIDED",
  "REPLACES_TARGET_ALREADY_REPLACED",
  // GAP-274: a repeated money write whose details differ from the one its
  // request key already recorded, or whose first record has since been
  // cancelled. Any other repeat is a success, not this.
  "REQUEST_KEY_REUSED",
  // GAP-20: skippable individual daily-lease days.
  "LEASE_DAY_ALREADY_EXCEPTED",
  "LEASE_DAY_EXCEPTION_ALREADY_VOIDED",
  "LEASE_DAY_ALREADY_CONFIRMED",
  // GAP-26: off the road.
  "VEHICLE_UNAVAILABILITY_OVERLAPS",
  "VEHICLE_UNAVAILABILITY_ALREADY_VOIDED",
  // GAP-185/F-12.
  "LOAN_CLOSED",
  "LOAN_PAYMENT_EXCEEDS_REMAINING",
  "LOAN_PAYMENT_ALREADY_VOIDED",
  // GAP-238 review 3/B: a settlement whose stated premise (what was left to
  // pay when the person decided) no longer holds.
  "LOAN_REMAINING_CHANGED",
  // N5 (evaluation, GAP-190): archiving a vehicle refuses while an open loan
  // still finances it.
  "VEHICLE_HAS_OPEN_LOAN",
  // GAP-239/F-1.12: an edit to an archived (or disposed) vehicle's details.
  // The driver/customer equivalent reuses PARTY_ARCHIVED.
  "VEHICLE_ARCHIVED",
  // GAP-264: a cost, incident or daily-lease day dated after its vehicle was
  // archived (new work on one is VEHICLE_ARCHIVED), and an archive refused
  // because the vehicle is still out on a rental or a daily lease.
  "DATED_AFTER_VEHICLE_ARCHIVED",
  "VEHICLE_HAS_RUNNING_LEASE",
  // GAP-264: the same refusal for a trip that is booked or under way.
  "VEHICLE_HAS_OPEN_TRIP",
  // M-10, 31 Aug 2026: a second `taken` deposit while one is already `held`
  // — closer to DM §10.4's one-deposit-per-party-per-lease shape than
  // summing across two rows, and the actual bug it closes: the driver's own
  // statement only ever showed the newest of the two.
  "DRIVER_ALREADY_HOLDING_DEPOSIT",
  // Not one of IG §3.3's documented rows — those are all deliberate AppError
  // throws. This is the fallback for the global handler when the exception
  // was not one, e.g. a database blip: a real 500 still needs a code on the
  // wire, and "there wasn't meant to be one" is not a valid response body.
  "INTERNAL_ERROR",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ErrorBody {
  error: string;
  code: ErrorCode;
  requestId: string;
  details?: unknown;
}

/**
 * GAP-44: `VEHICLE_DOUBLE_BOOKED`'s own `details` shape — the one error
 * code whose `details` a client actually reads (the others carry it but no
 * caller has needed it yet), so this is defined once here rather than
 * separately on each side, the same reason a Zod schema is (rule 2, the
 * five ordering rules TRACKER.md/Plan.md both cite): a hand-mirrored type
 * drifts, and what drifts here is which dates a Dialog offers to book.
 */
export interface VehicleDoubleBookedConflict {
  sourceType: "lease" | "daily_lease" | "trip";
  /** The conflicting entity's own start — always present; a lease's, a trip's or a daily lease's occupancy all start on a real date. */
  from: string;
  /** `null` for an open-ended lease or an ongoing daily lease — a trip always has both. */
  to: string | null;
  /** Resolved server-side (the customer/driver's own name) so the client never needs a second round trip just to word the conflict. */
  holderLabel: string;
  /** Trip only. */
  destination: string | null;
}

/**
 * GAP-238 review #8: `LOAN_PAYMENT_EXCEEDS_REMAINING`'s own figure, as data —
 * a refusal that only quoted it in prose left the client to quote its own,
 * possibly stale, copy of remaining-to-pay instead.
 */
export interface LoanPaymentExceedsRemainingDetails {
  /** Also `LOAN_REMAINING_CHANGED`'s own details: what is left to pay now, as the server reads it inside the locked write. */
  remainingToPayMinor: string;
}

export interface VehicleDoubleBookedDetails {
  conflict: VehicleDoubleBookedConflict;
  /** The first date, at or after the request's own start, that could hold a booking of the same length — `null` if none was found within the lookahead window, and always for a rental, which may have no length. */
  nextFreeFrom: string | null;
}

/** GAP-278: `LEASE_OVERLAPS` when a rental is being started — the rental already on those dates. */
export interface LeaseOverlapsDetails {
  leaseId: string;
  customerName: string;
  startDate: string;
  /** `null` for an open-ended rental. */
  endDate: string | null;
  /** The same customer from the same day: this is the rental the person was starting, saved by an earlier try. */
  alreadyStarted: boolean;
}

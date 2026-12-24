/**
 * FL §2.3 / W-49, one function per row. This is the only place a capability
 * is decided (IG §7.2) — the client's copy (UI §12.4) is convenience only,
 * and every handler re-checks here regardless of what the UI already hid.
 *
 * "Driver" is not a `business_member.role` — a linked driver never gets a
 * membership row (DM §3's CHECK constraint only allows owner/owner_manager/
 * manager). It is a role in this type only, assigned by which row the
 * identity-resolution query matched (queries/identity.ts).
 *
 * One row of the matrix is deliberately not a function here: "See another
 * driver's data" is not a capability a role either has or lacks — it is
 * enforced by driver_id scoping in the data layer (IG §7.1 rule 4), never by
 * trusting a claim in the token.
 *
 * `managePartnerCapital` (P7: `ownership_share`, `capital_contribution`,
 * `management_fee_agreement`, `partner_payout`) is, for now, the same flat
 * OWNERS check as `manageOpeningBalances` — not yet the per-vehicle
 * restriction that should eventually confine an `owner_manager` to vehicles
 * he actually owns or manages. That data (`ownership_share` itself) now
 * exists as of P7, which is what was missing before; the WHERE-clause
 * scoping on top of it — and the harder question of which table (ownership
 * vs. management) decides "his" vehicles for which action — is real design
 * work this pass did not do, recorded rather than guessed at.
 *
 * `viewReports` was the same flat stand-in a second time — corrected
 * 13 Aug 2026, D-17 (data-model.md §17): a manager's own scope is now
 * resolved at the handler that calls `getVehicleMonthReport`, never inside
 * that function itself (it is also called by `sumAllTimeEarnedForUser`,
 * partner.ts, for the unrelated partner-summary figure, and baking scope
 * into the shared function would have silently changed money there) —
 * the vehicles whose `management_fee_agreement` overlapped the reported
 * accounting period (INV-34), not the agreement's status today or at the
 * period's end. UC-71/72/74/76/78 stay whole-business for a manager on
 * purpose (use-cases.md W-59): a manager runs operations, so receivables,
 * cash, lost days and ageing are his working set regardless of which
 * vehicle a fee agreement names. `managePartnerCapital`'s own per-vehicle
 * restriction (the paragraph above) is the gap that remains undone.
 */

export type Role = "owner" | "owner_manager" | "manager" | "driver";

const STAFF: readonly Role[] = ["owner", "owner_manager", "manager"];
const OWNERS: readonly Role[] = ["owner", "owner_manager"];
const LINKED_DRIVER: readonly Role[] = ["driver"];

export type Capability =
  | "dailyOperations" // daily cards, trips, expenses, collections
  | "leaseAndTripLifecycle" // start/close a lease, close a trip
  | "manageEntities" // F-1.1/F-1.6/F-1.8/F-2.1: add and read vehicles, drivers, customers, link/unlink a driver's account — setup, not money
  | "manageOpeningBalances" // F-0.2/UC-09: the go-live starting position — owners only, like closePeriod below
  | "managePartnerCapital" // F-1.3/F-7.2: ownership shares, capital contributions, management agreements, partner payouts
  | "manageVehicleLoans" // GAP-185/F-12.1/UC-106: create/edit a loan, set the down payment — a capital commitment, owners only. Recording a payment/settling stays dailyOperations (F-12.2/F-12.3): the manager pays it
  | "manageMembers" // A11/W-57/F-1.4: invite, revoke, or change a business_member's role — access to the business itself, owners only. Driver-linking (F-1.8) is manageEntities instead: it never touches business_member, and F-1.8's own actor is "Manager"
  | "writeOffOrWaiveAboveThreshold"
  | "reverseReceipt" // F-8.2
  | "closePeriod" // F-9.1
  | "viewReports" // P11/UC-70/71/72/74/75/76/78: "owner, owner-manager, manager" — every report that doesn't say owners-only
  | "viewOwnerOnlyReports" // P11/UC-77/79/73/99 (GAP-18): "Sees: owner, owner-manager" only
  | "viewOwnData" // F-6.8/UC-59, P12: the linked driver's own read-only view — no other role has any use for it
  | "messagingKillSwitch"
  | "messagingConfig" // full config, not just the kill switch
  | "manageBusinessSettings"; // GAP-240/F-1.13/W-75: the business's working figures — waiver limit, deposit hold, paperwork warning, trip hold days. Owners only: the waiver limit is also the line writeOffOrWaiveAboveThreshold escalates at, so a role that could move it could grant itself any waiver

const MATRIX: Record<Capability, readonly Role[]> = {
  dailyOperations: STAFF,
  leaseAndTripLifecycle: STAFF,
  manageEntities: STAFF,
  manageOpeningBalances: OWNERS,
  managePartnerCapital: OWNERS,
  manageVehicleLoans: OWNERS,
  manageMembers: OWNERS,
  writeOffOrWaiveAboveThreshold: OWNERS,
  reverseReceipt: OWNERS,
  closePeriod: OWNERS,
  viewReports: STAFF,
  viewOwnerOnlyReports: OWNERS,
  viewOwnData: LINKED_DRIVER,
  messagingKillSwitch: STAFF,
  messagingConfig: OWNERS,
  manageBusinessSettings: OWNERS,
};

export function can(role: Role, capability: Capability): boolean {
  return MATRIX[capability].includes(role);
}

import type { ReportPartyType } from "@fleetsettle/shared/schemas";

/** U-6: no raw enum text on screen. Shared by every party-typed row that carries a `partyType` (UC-74/UC-75/UC-76's driver rows read as "Driver" too, via the same map) — moved out of `features/reports/` once `CloseMonthScreen`'s own recent-payments list needed it too, the same "shared rather than copied" reasoning `arrangementLabel.ts` already documents. */
export const PARTY_TYPE_LABEL: Record<ReportPartyType, string> = {
  customer: "Customer",
  driver: "Driver",
  partner: "Partner",
};

/**
 * B4/§6: every party name a report returns is nullable. Falls back to the
 * party **type**, not a bare dash, which would say nothing. The row still
 * renders either way — a debt with no name on file is still money owed, and
 * dropping it because a join found no name would be worse than showing
 * "Unnamed customer".
 */
export function partyDisplayName(name: string | null, type: ReportPartyType): string {
  return name ?? `Unnamed ${PARTY_TYPE_LABEL[type].toLowerCase()}`;
}

import type { DepositRow } from "../queries/driver-money.js";

export interface DepositParty {
  partyType: "customer" | "driver";
  partyCustomerId: string | null;
  partyDriverId: string | null;
}

/**
 * GAP-231: the deposit's party, the way the row says it — `partyType`, then
 * exactly the matching id set and the other null. The schema has no `CHECK`
 * tying the two columns to `party_type` (DM §10.4), so a row that breaks it
 * is a data defect, and answering 200 with a wrong or empty party would hide
 * it: this throws to the 500 path instead, which logs it (review of GAP-231,
 * F2). Pure, so a unit test covers it without a database.
 */
export function depositParty(
  row: Pick<DepositRow, "id" | "partyType" | "partyCustomerId" | "partyDriverId">,
): DepositParty {
  const consistent =
    row.partyType === "customer"
      ? row.partyCustomerId !== null && row.partyDriverId === null
      : row.partyDriverId !== null && row.partyCustomerId === null;
  if (!consistent) {
    throw new Error(
      `deposit ${row.id} is party_type '${row.partyType}' but does not name exactly that party`,
    );
  }
  return {
    partyType: row.partyType,
    partyCustomerId: row.partyCustomerId,
    partyDriverId: row.partyDriverId,
  };
}

import type { ReportPartyType } from "@fleetsettle/shared/schemas";
import { PARTY_TYPE_LABEL, partyDisplayName } from "../../lib/partyTypeLabel.js";
import type { ReportFileColumn } from "./ReportTable.js";

interface PartyRow {
  partyName: string | null;
  partyType: ReportPartyType;
}

/** "Who" and "Type", the first two columns of both lists of who owes what (UC-74, UC-78). */
export const PARTY_COLUMNS: ReportFileColumn<PartyRow>[] = [
  {
    key: "party",
    header: "Who",
    text: (row) => partyDisplayName(row.partyName, row.partyType),
    sort: (row) => ({ kind: "text", value: row.partyName }),
  },
  {
    key: "type",
    header: "Type",
    text: (row) => PARTY_TYPE_LABEL[row.partyType],
    sort: (row) => ({ kind: "text", value: PARTY_TYPE_LABEL[row.partyType] }),
  },
];

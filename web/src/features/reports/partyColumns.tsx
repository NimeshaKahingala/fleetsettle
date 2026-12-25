import type { ReportPartyType } from "@fleetsettle/shared/schemas";
import { PARTY_TYPE_LABEL } from "../../lib/partyTypeLabel.js";
import { PartyName } from "./PartyName.js";
import type { ReportTableColumn } from "./ReportTable.js";

interface PartyRow {
  partyName: string | null;
  partyType: ReportPartyType;
}

/** "Who" and "Type", the first two columns of both lists of who owes what (UC-74, UC-78). */
export const PARTY_COLUMNS: ReportTableColumn<PartyRow>[] = [
  {
    key: "party",
    header: "Who",
    render: (row) => <PartyName value={row.partyName} type={row.partyType} />,
    sort: (row) => ({ kind: "text", value: row.partyName }),
  },
  {
    key: "type",
    header: "Type",
    render: (row) => PARTY_TYPE_LABEL[row.partyType],
    sort: (row) => ({ kind: "text", value: PARTY_TYPE_LABEL[row.partyType] }),
  },
];

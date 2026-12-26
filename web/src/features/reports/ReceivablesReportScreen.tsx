import { parse } from "@fleetsettle/shared";
import type { ReceivablesResponse } from "@fleetsettle/shared/schemas";
import { useQuery } from "@tanstack/react-query";
import { QueryStateFailure } from "../../components/QueryState.js";
import { useApi } from "../../lib/ApiContext.js";
import { formatShortDate } from "../../lib/formatShortDate.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { PARTY_COLUMNS } from "./partyColumns.js";
import { toFileTable } from "./reportCsv.js";
import { datesAsRead } from "./reportOutput.js";
import { ReportScreen } from "./ReportScreen.js";
import { ReportTable, type ReportFileColumn } from "./ReportTable.js";

export interface ReceivablesReportScreenProps {
  onBack: () => void;
}

const COLUMNS: ReportFileColumn<ReceivablesResponse[number]>[] = [
  ...PARTY_COLUMNS,
  {
    key: "outstanding",
    header: "Outstanding",
    align: "end",
    money: (row) => parse(row.outstandingMinor),
  },
  {
    key: "oldestDueOn",
    header: "Oldest due",
    align: "end",
    text: (row) => formatShortDate(row.oldestDueOn),
    file: [{ header: "Oldest due", value: (row) => row.oldestDueOn }],
    sort: (row) => ({ kind: "date", value: row.oldestDueOn }),
  },
];

/**
 * UC-74 / `GET /api/reports/receivables` — §5.3's own "table, not a chart":
 * this is a work list the reader acts on, not a magnitude to compare, so
 * `ReportScreen`'s chart/table toggle never applies here (no `chart` prop).
 * Already sorted largest-outstanding-first by the domain layer
 * (`getReceivablesReport`) — this screen renders the array as given rather
 * than re-deriving the order.
 */
export function ReceivablesReportScreen({ onBack }: ReceivablesReportScreenProps) {
  const api = useApi();
  const query = useQuery({
    queryKey: ["reports", "receivables"],
    queryFn: () => api.get<ReceivablesResponse>("/api/reports/receivables"),
  });
  const state = useQueryState(query);
  const rows = state.kind === "ready" ? state.data : [];

  return (
    <ReportScreen
      title="Who owes us"
      onBack={onBack}
      table={
        state.kind === "error" ? (
          <QueryStateFailure error={state.error} retry={state.retry} of="who owes us" />
        ) : state.kind !== "ready" ? (
          <p className="text-body text-ink-muted">Loading who owes us…</p>
        ) : state.data.length === 0 ? (
          <p className="text-body text-ink-secondary">No one owes us anything.</p>
        ) : (
          <ReportTable
            columns={COLUMNS}
            rows={state.data}
            rowKey={(row) => row.partyId}
            sortable
            defaultSort={{ key: "outstanding", direction: "descending" }}
          />
        )
      }
      output={
        rows.length === 0
          ? undefined
          : {
              dates: datesAsRead(query.dataUpdatedAt),
              readAt: query.dataUpdatedAt,
              file: () => toFileTable({ columns: COLUMNS, rows }),
              paper: (
                <ReportTable columns={COLUMNS} rows={rows} rowKey={(row) => row.partyId} paper />
              ),
            }
      }
    />
  );
}

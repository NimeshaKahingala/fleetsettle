import { parse, type BusinessDate } from "@fleetsettle/shared";
import { ageingBucketSchema, type AgeingResponse } from "@fleetsettle/shared/schemas";
import { useQuery } from "@tanstack/react-query";
import { DateField } from "../../components/DateField.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { Badge } from "../../design/primitives/Badge.js";
import { useApi } from "../../lib/ApiContext.js";
import { AGEING_BUCKET_LABEL, AGEING_BUCKET_VARIANT } from "../../lib/ageingBucket.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { PARTY_COLUMNS } from "./partyColumns.js";
import { toFileTable } from "./reportCsv.js";
import { datesAsOf } from "./reportOutput.js";
import { ReportScreen } from "./ReportScreen.js";
import { ReportTable, type ReportFileColumn } from "./ReportTable.js";

export interface AgeingReportScreenProps {
  asOfDate: BusinessDate;
  today: BusinessDate;
  onParamsChange: (asOfDate: BusinessDate) => void;
  onBack: () => void;
}

const COLUMNS: ReportFileColumn<AgeingResponse[number]>[] = [
  ...PARTY_COLUMNS,
  {
    key: "bucket",
    header: "Age",
    text: (row) => AGEING_BUCKET_LABEL[row.bucket],
    render: (row) => (
      <Badge variant={AGEING_BUCKET_VARIANT[row.bucket]}>{AGEING_BUCKET_LABEL[row.bucket]}</Badge>
    ),
    // By how late, not by the label: "61–90 days" is older than "Over 90 days" to an alphabet.
    sort: (row) => ({ kind: "number", value: ageingBucketSchema.options.indexOf(row.bucket) }),
  },
  {
    key: "outstanding",
    header: "Outstanding",
    align: "end",
    money: (row) => parse(row.outstandingMinor),
  },
];

/** A party has one row per age, so the party alone names several rows. */
function rowKey(row: AgeingResponse[number]): string {
  return [row.partyType, row.partyId, row.bucket].join("-");
}

/**
 * UC-78 / `GET /api/reports/ageing` — the UC-74 list bucketed **from the
 * agreed settlement point, not the calendar** (UC-37), so a weekly settler
 * never reads as overdue on a Thursday. A work list, not a magnitude to
 * compare (§5.3's own "table, not a chart"), the same shape
 * `ReceivablesReportScreen` already uses — no `chart` prop.
 */
export function AgeingReportScreen({
  asOfDate,
  today,
  onParamsChange,
  onBack,
}: AgeingReportScreenProps) {
  const api = useApi();
  const query = useQuery({
    queryKey: ["reports", "ageing", asOfDate],
    queryFn: () => api.get<AgeingResponse>(`/api/reports/ageing?asOfDate=${asOfDate}`),
  });
  const state = useQueryState(query);
  const rows = state.kind === "ready" ? state.data : [];

  const paramsForm = (
    <div data-view-fields>
      <DateField label="As of" value={asOfDate} today={today} onChange={onParamsChange} />
    </div>
  );

  return (
    <ReportScreen
      title="Who is overdue, and by how long"
      onBack={onBack}
      controls={paramsForm}
      table={
        <>
          {state.kind === "error" ? (
            <QueryStateFailure error={state.error} retry={state.retry} of="ageing" />
          ) : state.kind !== "ready" ? (
            <p className="text-body text-ink-muted">Loading…</p>
          ) : state.data.length === 0 ? (
            <p className="text-body text-ink-secondary">No one is overdue.</p>
          ) : (
            <ReportTable columns={COLUMNS} rows={state.data} rowKey={rowKey} sortable />
          )}
        </>
      }
      output={
        rows.length === 0
          ? undefined
          : {
              dates: datesAsOf(asOfDate),
              readAt: query.dataUpdatedAt,
              file: () => toFileTable({ columns: COLUMNS, rows }),
              paper: <ReportTable columns={COLUMNS} rows={rows} rowKey={rowKey} paper />,
            }
      }
    />
  );
}

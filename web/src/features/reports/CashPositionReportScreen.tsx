import { format, parse, toDecimal } from "@fleetsettle/shared";
import type { CashPositionResponse } from "@fleetsettle/shared/schemas";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, LabelList, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { Money } from "../../components/Money.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { StatTile } from "../../design/primitives/StatTile.js";
import { useApi } from "../../lib/ApiContext.js";
import { toAxisValue } from "../../lib/chartAxis.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { toFileTable, type FileTable } from "./reportCsv.js";
import { datesAsRead } from "./reportOutput.js";
import { PaperFigure } from "./ReportPaper.js";
import { ReportScreen } from "./ReportScreen.js";
import { ReportTable, type ReportFileColumn, type ReportTableProps } from "./ReportTable.js";

export interface CashPositionReportScreenProps {
  onBack: () => void;
}

const CHART_COLORS = [
  "var(--color-chart-1)",
  "var(--color-chart-3)",
  "var(--color-chart-4)",
  "var(--color-chart-5)",
  "var(--color-chart-6)",
  "var(--color-chart-7)",
];

/**
 * One stacked bar, one row: every partner's `heldMinor` plus
 * `depositsHeldMinor` as its own, visually distinct final segment — §6.13's
 * "never netted in" applied to the chart, not only the figures. Recharts
 * stacks multiple `dataKey`s sharing one `stackId` into one bar, so each
 * partner becomes its own series against a single-row dataset.
 */
function CashStackedBar({ data }: { data: CashPositionResponse }) {
  const row: Record<string, number | string> = { name: "Cash" };
  for (const partner of data.partners) {
    row[partner.userId] = toAxisValue(parse(partner.heldMinor));
  }
  row["deposits"] = toAxisValue(parse(data.depositsHeldMinor));

  return (
    <ResponsiveContainer width="100%" height={120}>
      <BarChart data={[row]} layout="vertical" margin={{ top: 4, right: 16, bottom: 4, left: 4 }}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="name" hide />
        {data.partners.map((partner, i) => (
          <Bar
            key={partner.userId}
            dataKey={partner.userId}
            stackId="cash"
            fill={CHART_COLORS[i % CHART_COLORS.length]}
          >
            <LabelList
              dataKey={partner.userId}
              position="center"
              fill="var(--color-surface)"
              fontSize={12}
              formatter={() => partner.displayName ?? "Unnamed partner"}
            />
          </Bar>
        ))}
        <Bar dataKey="deposits" stackId="cash" fill="var(--color-ink-faint)">
          <LabelList
            dataKey="deposits"
            position="center"
            fill="var(--color-surface)"
            fontSize={12}
            formatter={() => "Held as deposits"}
          />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

const PARTNER_COLUMNS: ReportFileColumn<CashPositionResponse["partners"][number]>[] = [
  {
    key: "name",
    header: "Partner",
    text: (row) => row.displayName ?? "Unnamed partner",
    sort: (row) => ({ kind: "text", value: row.displayName }),
  },
  {
    key: "held",
    header: "Held",
    align: "end",
    money: (row) => parse(row.heldMinor),
  },
];

const BANKED_COLUMNS: ReportFileColumn<CashPositionResponse["banked"][number]>[] = [
  {
    key: "destination",
    header: "Account",
    text: (row) => row.destination,
    sort: (row) => ({ kind: "text", value: row.destination }),
  },
  {
    key: "held",
    header: "Held",
    align: "end",
    money: (row) => parse(row.heldMinor),
  },
];

const DRIVER_ADVANCE_COLUMNS: ReportFileColumn<CashPositionResponse["driverAdvances"][number]>[] = [
  {
    key: "driver",
    header: "Driver",
    text: (row) => row.driverName ?? "Unnamed driver",
    sort: (row) => ({ kind: "text", value: row.driverName }),
  },
  {
    key: "outstanding",
    header: "Outstanding",
    align: "end",
    money: (row) => parse(row.outstandingMinor),
  },
];

/** One of the report's three lists, as the screen and paper show it. */
function CashList<Row>({
  heading,
  empty,
  paper = false,
  ...table
}: {
  heading: string;
  /** Said when nothing is listed. */
  empty?: string;
  paper?: boolean;
} & Pick<ReportTableProps<Row>, "columns" | "rows" | "rowKey">) {
  return (
    <>
      <p className="text-caption text-ink-muted">{heading}</p>
      {table.rows.length === 0 && empty !== undefined ? (
        <p className="text-body-sm text-ink-secondary">{empty}</p>
      ) : (
        <ReportTable {...table} sortable paper={paper} />
      )}
    </>
  );
}

const PARTNERS = "Held per partner";
const BANKED = "In each account";
const ADVANCES = "With drivers, as advances";
const DEPOSITS = "Held as deposits";

function CashBreakdowns({ data, paper = false }: { data: CashPositionResponse; paper?: boolean }) {
  return (
    <>
      <div className="flex flex-col gap-1">
        <CashList
          heading={BANKED}
          empty="Nothing banked yet."
          columns={BANKED_COLUMNS}
          rows={data.banked}
          rowKey={(row) => row.destination}
          paper={paper}
        />
      </div>
      <div className="flex flex-col gap-1">
        <CashList
          heading={ADVANCES}
          empty="No advances outstanding."
          columns={DRIVER_ADVANCE_COLUMNS}
          rows={data.driverAdvances}
          rowKey={(row) => row.driverId}
          paper={paper}
        />
      </div>
    </>
  );
}

/**
 * Three lists and the deposits, in one table: who or where, then an amount
 * column for each list. One shared "Held" column would invite adding cash,
 * bank and deposits together, which is the netting this report refuses (§6.13).
 */
function toCashFile(data: CashPositionResponse): FileTable {
  const lists = [
    {
      heading: PARTNERS,
      rows: toFileTable({ columns: PARTNER_COLUMNS, rows: data.partners }).rows,
    },
    { heading: BANKED, rows: toFileTable({ columns: BANKED_COLUMNS, rows: data.banked }).rows },
    {
      heading: ADVANCES,
      rows: toFileTable({ columns: DRIVER_ADVANCE_COLUMNS, rows: data.driverAdvances }).rows,
    },
    {
      heading: DEPOSITS,
      rows: [["Deposits", { number: toDecimal(parse(data.depositsHeldMinor)) }]],
    },
  ];
  return {
    headers: ["Name", ...lists.map((list) => `${list.heading} (Rs)`)],
    rows: lists.flatMap((list) =>
      list.rows.map(([name = "", amount = ""]) => [
        name,
        ...lists.map((other) => (other === list ? amount : "")),
      ]),
    ),
  };
}

/**
 * UC-75 / `GET /api/reports/cash-position` — **Wave 2, the full contract.**
 * GAP-70 closed: `heldMinor` nets `received − banked − advanced`, and this
 * screen now gives the two subtrahends their own place to be seen, exactly
 * as UI §11.1 asks ("a breakdown by bank account and by driver advance") —
 * the report can now say *where* the missing money went, not only that it
 * is missing (W-56). Both breakdowns are kept arithmetically consistent
 * with `heldMinor`'s own simplification rather than a corrected version of
 * it (DM §15's own stated reason) — a `part_settled` advance counts at its
 * full amount in both places.
 */
export function CashPositionReportScreen({ onBack }: CashPositionReportScreenProps) {
  const api = useApi();
  const query = useQuery({
    queryKey: ["reports", "cash-position"],
    queryFn: () => api.get<CashPositionResponse>("/api/reports/cash-position"),
  });
  const state = useQueryState(query);

  // GAP-101/F2: `ReportScreen`'s own chrome (title, back button) stays up
  // regardless of the read's outcome — only the body changes, so a failed
  // read never traps the manager behind a screen with no way back.
  if (state.kind === "error") {
    return (
      <ReportScreen
        title="Where is our cash"
        onBack={onBack}
        table={<QueryStateFailure error={state.error} retry={state.retry} of="the cash position" />}
      />
    );
  }
  if (state.kind !== "ready") {
    return (
      <ReportScreen
        title="Where is our cash"
        onBack={onBack}
        table={<p className="text-body text-ink-muted">Loading…</p>}
      />
    );
  }

  const data = state.data;
  const deposits = parse(data.depositsHeldMinor);
  const lists = [data.partners, data.banked, data.driverAdvances];
  // Deposits held are a figure to hand over even with no list beside them, as the year's overheads are.
  const empty = lists.every((list) => list.length === 0) && deposits === 0n;

  // In both views on a phone, where only one shows at a time; once, with the
  // table, where both do.
  const breakdowns = <CashBreakdowns data={data} />;

  return (
    <ReportScreen
      title="Where is our cash"
      onBack={onBack}
      summary={
        <div className="grid grid-cols-2 gap-2">
          {data.partners.map((p) => (
            <StatTile
              key={p.userId}
              label={p.displayName ?? "Unnamed partner"}
              value={<Money value={parse(p.heldMinor)} />}
            />
          ))}
        </div>
      }
      chart={(wide) => (
        <div className="flex flex-col gap-4 pt-1">
          <CashStackedBar data={data} />
          <p className="text-caption text-ink-muted">
            Rs {format(deposits)} held as deposits — a liability, not partner cash.
          </p>
          {wide ? null : breakdowns}
        </div>
      )}
      table={(wide) => (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <CashList
              heading={PARTNERS}
              columns={PARTNER_COLUMNS}
              rows={data.partners}
              rowKey={(row) => row.userId}
            />
            {/* The chart beside it already says this, and why it is kept apart. */}
            {wide ? null : (
              <p className="text-body-sm text-ink-secondary">
                Held as deposits: <Money value={deposits} />
              </p>
            )}
          </div>
          {breakdowns}
        </div>
      )}
      output={
        empty
          ? undefined
          : {
              dates: datesAsRead(query.dataUpdatedAt),
              readAt: query.dataUpdatedAt,
              file: () => toCashFile(data),
              paper: (
                <>
                  <div className="flex flex-col gap-1">
                    <CashList
                      heading={PARTNERS}
                      columns={PARTNER_COLUMNS}
                      rows={data.partners}
                      rowKey={(row) => row.userId}
                      paper
                    />
                  </div>
                  <CashBreakdowns data={data} paper />
                  <div>
                    <PaperFigure label={DEPOSITS} value={<Money value={deposits} />} />
                    <p className="px-3 text-caption text-ink-secondary">
                      A liability, not partner cash.
                    </p>
                  </div>
                </>
              ),
            }
      }
    />
  );
}

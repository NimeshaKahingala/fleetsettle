import { parse } from "@fleetsettle/shared";
import type { DistributableCashResponse } from "@fleetsettle/shared/schemas";
import { useQuery } from "@tanstack/react-query";
import { Money } from "../../components/Money.js";
import { NotAvailable } from "../../components/NotAvailable.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { StatTile } from "../../design/primitives/StatTile.js";
import { useApi } from "../../lib/ApiContext.js";
import { cn } from "../../lib/cn.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { NOT_RECORDED, toFileTable } from "./reportCsv.js";
import { datesAsRead } from "./reportOutput.js";
import { ReportScreen } from "./ReportScreen.js";
import { ReportTable, type ReportTableMoneyColumn } from "./ReportTable.js";

export interface DistributableCashReportScreenProps {
  onBack: () => void;
}

const NO_INSTALMENT = "a loan has no monthly instalment set";

const orNull = (wire: string | null) => (wire === null ? null : parse(wire));

/** One tile each on screen, one row of four on paper and in the file. */
const FIGURES: ReportTableMoneyColumn<DistributableCashResponse>[] = [
  {
    key: "cashOnHand",
    header: "Cash on hand and in bank",
    align: "end",
    money: (row) => parse(row.cashOnHandMinor),
  },
  {
    key: "deposits",
    header: "Held as deposits",
    align: "end",
    money: (row) => parse(row.depositsHeldMinor),
  },
  {
    key: "instalments",
    header: "Loan instalments due",
    align: "end",
    money: (row) => orNull(row.loanInstalmentsDueMinor),
    unavailable: NO_INSTALMENT,
  },
  {
    key: "distributable",
    header: "Safe to take out",
    align: "end",
    money: (row) => orNull(row.distributableMinor),
    unavailable: NO_INSTALMENT,
  },
];

function FigureTile({
  column,
  data,
  ...tile
}: {
  column: ReportTableMoneyColumn<DistributableCashResponse>;
  data: DistributableCashResponse;
  size?: "hero";
  className?: string;
}) {
  const value = column.money(data);
  return (
    <StatTile
      label={column.header}
      value={
        value === null ? (
          <NotAvailable reason={column.unavailable ?? NOT_RECORDED} />
        ) : (
          <Money value={value} />
        )
      }
      {...tile}
    />
  );
}

/**
 * GAP-186/UC-109, W-70: "cash on hand and in bank, less deposits held, less
 * loan instalments due" — a cash report, not a capital one (`viewReports`,
 * a manager sees this too). No chart/table toggle (`ReportScreen`'s `table`
 * slot alone) — this is one figure and its three inputs, not a work list
 * or a magnitude to compare across a series.
 *
 * `loanInstalmentsDueMinor`/`distributableMinor` come back `null` together
 * whenever an open loan has no monthly instalment figure to compute "due"
 * from — rendered as `NotAvailable`, never a fabricated 0 (W-56): "the
 * single most expensive wrong number... because someone acts on it by
 * moving money out of the business."
 */
export function DistributableCashReportScreen({ onBack }: DistributableCashReportScreenProps) {
  const api = useApi();
  const query = useQuery({
    queryKey: ["reports", "distributable-cash"],
    queryFn: () => api.get<DistributableCashResponse>("/api/reports/distributable-cash"),
  });
  const state = useQueryState(query);

  return (
    <ReportScreen
      title="What can we safely take out"
      onBack={onBack}
      table={(wide) =>
        state.kind === "error" ? (
          <QueryStateFailure
            error={state.error}
            retry={state.retry}
            of="what we can safely take out"
          />
        ) : state.kind !== "ready" ? (
          <p className="text-body text-ink-muted">Loading what we can safely take out…</p>
        ) : (
          <div className={cn("grid gap-2", wide ? "grid-cols-3" : "sm:grid-cols-2")}>
            {FIGURES.map((column, index) => (
              <FigureTile
                key={column.key}
                column={column}
                data={state.data}
                // The answer leads; the three before it are what it is made of.
                {...(index === FIGURES.length - 1
                  ? { size: "hero" as const, className: wide ? "col-span-3" : "sm:col-span-2" }
                  : {})}
              />
            ))}
          </div>
        )
      }
      output={
        state.kind !== "ready"
          ? undefined
          : {
              dates: datesAsRead(query.dataUpdatedAt),
              readAt: query.dataUpdatedAt,
              file: () => toFileTable({ columns: FIGURES, rows: [state.data] }),
              paper: (
                <ReportTable columns={FIGURES} rows={[state.data]} rowKey={() => "figures"} paper />
              ),
            }
      }
    />
  );
}

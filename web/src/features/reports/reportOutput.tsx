import { businessDateAt, businessToday, type BusinessDate } from "@fleetsettle/shared";
import type { VehicleResponse } from "@fleetsettle/shared/schemas";
import { useQuery } from "@tanstack/react-query";
import { Download, Printer } from "lucide-react";
import { Button } from "../../design/primitives/Button.js";
import { useApi } from "../../lib/ApiContext.js";
import { cn } from "../../lib/cn.js";
import { formatShortDate } from "../../lib/formatShortDate.js";
import { saveBlob } from "../../lib/saveBlob.js";
import { useSelectedBusiness } from "../../lib/useSelectedBusiness.js";
import { reportFileName, toCsv, type FileTable } from "./reportCsv.js";
import { usePrinting } from "./usePrinting.js";

/** Which days a report's figures are for: `words` on paper, `stamp` in a file's name. */
export interface ReportDates {
  words: string;
  stamp: string;
}

/**
 * What a report can hand over once its figures are on screen (M-51). A report
 * gives this only when it has loaded and has something in it, so a read that
 * is loading, failed or refused offers nothing to download or print.
 */
export interface ReportOutput {
  dates: ReportDates;
  /** The registration, for a report about one vehicle: its table does not say which. */
  vehicle?: string;
  /** For a table too wide for a page standing up. */
  landscape?: boolean;
  file: () => FileTable;
  paper: React.ReactNode;
}

export function datesBetween(from: string, to: string): ReportDates {
  return { words: `${formatShortDate(from)} – ${formatShortDate(to)}`, stamp: `${from}-to-${to}` };
}

export function datesAsOf(date: string): ReportDates {
  return { words: `As of ${formatShortDate(date)}`, stamp: date };
}

/** For a report with no dates of its own: the business day its figures were read, which is not always the day they are printed. */
export function datesAsRead(dataUpdatedAt: number): ReportDates {
  return datesAsOf(businessDateAt(new Date(dataUpdatedAt)));
}

/** The vehicle's registration, from the list the report's own vehicle field reads. Undefined until it is known: a page that cannot say which vehicle it is about is not a record of anything. */
export function useRegistration(vehicleId: string | undefined): string | undefined {
  const api = useApi();
  const { data } = useQuery({
    queryKey: ["vehicle"],
    queryFn: () => api.get<VehicleResponse[]>("/api/vehicle"),
  });
  return data?.find((vehicle) => vehicle.id === vehicleId)?.registration;
}

/** A file about one vehicle names it on every row, so it still says so once it has been renamed or added to another. */
function withVehicle({ headers, rows }: FileTable, vehicle: string): FileTable {
  return { headers: ["Vehicle", ...headers], rows: rows.map((row) => [vehicle, ...row]) };
}

export function ReportActions({ title, output }: { title: string; output: ReportOutput }) {
  const { dates, vehicle, file } = output;
  const download = () => {
    const table = vehicle === undefined ? file() : withVehicle(file(), vehicle);
    saveBlob(
      new Blob([toCsv(table)], { type: "text/csv;charset=utf-8" }),
      reportFileName(title, vehicle, dates.stamp),
    );
  };
  return (
    <div className="flex shrink-0 gap-2">
      <Button variant="outline" onClick={download}>
        <Download className="size-4" aria-hidden />
        Download CSV
      </Button>
      <Button variant="outline" onClick={() => window.print()}>
        <Printer className="size-4" aria-hidden />
        Print
      </Button>
    </div>
  );
}

/**
 * The one printed frame every report shares. In the page only while it
 * prints, so nothing on screen is ever there twice; `.print-area`
 * (`tokens.css`) hides everything else, as it does for the driver statement.
 */
export function ReportPaper({ title, output }: { title: string; output: ReportOutput }) {
  return usePrinting() ? <Paper title={title} output={output} /> : null;
}

function Paper({ title, output }: { title: string; output: ReportOutput }) {
  const business = useSelectedBusiness();
  const printedOn: BusinessDate = businessToday();
  return (
    <article
      className={cn(
        "print-area hidden print:block",
        output.landscape === true ? "print-landscape" : "print-portrait",
      )}
    >
      <header className="mb-4">
        <p className="text-body-sm text-ink-secondary">{business.name}</p>
        <h1 className="text-title-lg font-semibold text-ink-primary">{title}</h1>
        {output.vehicle !== undefined ? (
          <p className="text-body text-ink-primary">{output.vehicle}</p>
        ) : null}
        <p className="text-body-sm text-ink-primary">{output.dates.words}</p>
        <p className="text-caption text-ink-secondary">Printed on {formatShortDate(printedOn)}</p>
      </header>
      <div className="space-y-5">{output.paper}</div>
    </article>
  );
}

/** A figure that stands outside the table, as its tile does on screen. */
export function PaperFigure({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <p className="flex justify-between gap-3 px-3 text-body font-medium text-ink-primary">
      <span>{label}</span>
      {value}
    </p>
  );
}

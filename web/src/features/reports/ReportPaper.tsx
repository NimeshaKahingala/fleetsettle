import { businessToday } from "@fleetsettle/shared";
import { Download, Printer } from "lucide-react";
import { Button } from "../../design/primitives/Button.js";
import { cn } from "../../lib/cn.js";
import { formatShortDate } from "../../lib/formatShortDate.js";
import { saveBlob } from "../../lib/saveBlob.js";
import { useSelectedBusiness } from "../../lib/useSelectedBusiness.js";
import { reportFileName, toCsv, type FileTable } from "./reportCsv.js";
import type { ReportOutput } from "./reportOutput.js";
import { usePrinting } from "./usePrinting.js";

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
        <p className="text-caption text-ink-secondary">
          Printed on {formatShortDate(businessToday())}
        </p>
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

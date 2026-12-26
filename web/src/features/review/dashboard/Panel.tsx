import { ChevronRight } from "lucide-react";
import { useId } from "react";
import { QueryStateFailure } from "../../../components/QueryState.js";
import { Card } from "../../../design/primitives/Card.js";
import { cn } from "../../../lib/cn.js";
import { rowButtonFocus } from "../../../lib/rowButtonFocus.js";
import type { QueryState } from "../../../lib/useQueryState.js";

export interface PanelProps {
  title: string;
  /** The full report this panel's figures come from. */
  report: { name: string; open: () => void };
  className?: string;
  children: React.ReactNode;
}

/** One question the dashboard answers. Its only control leads to the report behind it; nothing here writes. */
export function Panel({ title, report, className, children }: PanelProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={cn("min-w-0", className)}>
      <Card className="flex h-full flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h3 id={headingId} className="text-body font-medium text-ink-primary">
            {title}
          </h3>
          <button
            type="button"
            onClick={report.open}
            aria-label={`Open report: ${report.name}`}
            className={cn(
              "-my-2 -mr-2 flex min-h-tap shrink-0 items-center gap-1 rounded-sm px-2 text-body-sm text-brand-ink active:bg-brand-wash",
              rowButtonFocus,
            )}
          >
            Open report
            <ChevronRight className="size-4" aria-hidden />
          </button>
        </div>
        {children}
      </Card>
    </section>
  );
}

/** A panel's own loading and failure (M-28): one that fails leaves the others standing. */
export function PanelBody<T>({
  state,
  of,
  children,
}: {
  state: QueryState<T>;
  of: string;
  children: (data: T) => React.ReactNode;
}) {
  if (state.kind === "error") {
    return <QueryStateFailure error={state.error} retry={state.retry} of={of} />;
  }
  if (state.kind !== "ready") return <p className="text-body text-ink-muted">Loading…</p>;
  return <>{children(state.data)}</>;
}

/** The one figure a panel leads with. */
export function Lead({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-label text-ink-secondary">{label}</p>
      <div className="text-title-lg font-semibold text-ink-primary">{children}</div>
    </div>
  );
}

/** Label left, figure right. The label wraps; the figure never does (§8.2). */
export function Line({
  label,
  note,
  children,
}: {
  label: React.ReactNode;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-10 items-center justify-between gap-3 border-b border-line-hairline py-1 text-body-sm last:border-b-0">
      <span className="min-w-0 text-ink-secondary">
        {label}
        {note !== undefined ? (
          <span className="block text-caption text-ink-muted">{note}</span>
        ) : null}
      </span>
      <span className="shrink-0 text-right">{children}</span>
    </div>
  );
}

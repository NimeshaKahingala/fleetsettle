import { parse } from "@fleetsettle/shared";
import type { LateFactLine } from "@fleetsettle/shared/schemas";
import { Money } from "../../components/Money.js";
import { Badge } from "../../design/primitives/Badge.js";
import { cn } from "../../lib/cn.js";
import { formatPeriodLabel } from "../../lib/formatPeriodLabel.js";

/**
 * F-8.1/GAP-188: the entries inside a month's totals that belong to an
 * earlier one. The caption says the figures "allow for" them, never that they
 * were counted at the amount listed: the API lists a late receivable in full
 * while the totals count it less any waiver, so an automatically waived
 * mileage charge is listed here and adds nothing to "Earned". Spans
 * throughout, because the vehicle card that holds it is a button.
 */
export function LateFacts({
  facts,
  className,
}: {
  facts: LateFactLine[] | undefined;
  className?: string;
}) {
  if (facts === undefined || facts.length === 0) return null;
  return (
    <span className={cn("flex flex-col gap-2 border-t border-line-hairline pt-2", className)}>
      <span className="text-caption text-ink-muted">The figures above already allow for these</span>
      {facts.map((fact) => (
        <span key={fact.id} className="flex items-start justify-between gap-2 text-body-sm">
          <span className="flex min-w-0 flex-col items-start gap-1 text-ink-secondary">
            <span>
              {fact.sign === "earned" ? "Earned" : "Spent"} · {fact.label}
            </span>
            <Badge variant="neutral">
              Belongs to {formatPeriodLabel(fact.belongsToPeriodStart)}
            </Badge>
          </span>
          <Money value={parse(fact.amountMinor)} className="shrink-0" />
        </span>
      ))}
    </span>
  );
}

import { parse } from "@fleetsettle/shared";
import type { LateFactLine } from "@fleetsettle/shared/schemas";
import { Money } from "../../components/Money.js";
import { Badge } from "../../design/primitives/Badge.js";
import { cn } from "../../lib/cn.js";
import { formatPeriodLabel } from "../../lib/formatPeriodLabel.js";

/**
 * F-8.1/GAP-188: the entries inside a month's totals that belong to an
 * earlier one. They add up to what the totals took (GAP-250): a waived charge
 * is listed in full with the waiver below it as a minus, so an automatically
 * waived mileage charge adds nothing to "Earned" and still shows. Spans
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
        <span
          key={`${fact.id}-${fact.line}`}
          className="flex items-start justify-between gap-2 text-body-sm"
        >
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

import { parse, stillOwedOnWire } from "@fleetsettle/shared";
import type { LeaseObligationRow } from "@fleetsettle/shared/schemas";
import { OPEN_OBLIGATION_STATUSES } from "../lib/obligationStatusLabel.js";
import { Money } from "./Money.js";

/** The figure on a due's row (M-57): what is still owed, and beside a smaller figure what it was out of. A due that is finished shows its amount. */
export function StillOwed({ due }: { due: LeaseObligationRow }) {
  const amountMinor = parse(due.amountMinor);
  const owedMinor = stillOwedOnWire(due);
  if (!OPEN_OBLIGATION_STATUSES.has(due.status) || owedMinor === amountMinor) {
    return <Money value={amountMinor} />;
  }
  return (
    <span className="flex flex-col items-end">
      <Money value={owedMinor} />
      <span className="text-caption text-ink-muted">
        still owed of <Money value={amountMinor} className="text-ink-muted" />
      </span>
    </span>
  );
}

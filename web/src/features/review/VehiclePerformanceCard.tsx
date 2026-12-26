import { parse } from "@fleetsettle/shared";
import type { VehicleMonthRow } from "@fleetsettle/shared/schemas";
import { AlertTriangle } from "lucide-react";
import { Card } from "../../design/primitives/Card.js";
import { Money } from "../../components/Money.js";
import { NotAvailable } from "../../components/NotAvailable.js";
import { cn } from "../../lib/cn.js";
import { LateFacts } from "./LateFacts.js";

export interface VehiclePerformanceCardProps {
  vehicle: VehicleMonthRow;
  /** This signed-in user's own share of `vehicle`'s profit — `undefined` if they hold no share of it. */
  myShareMinor: string | undefined;
  warning?: string;
  onClick: () => void;
  /** Classes for the Card, and for its Earned/Spent/My share rows — how `This month` hands those three over to the comparison attached beneath (M-49). */
  className?: string;
  rowsClassName?: string;
}

/**
 * B4-REPORTS-DESIGN.md §5.5: "Both tabs render the same
 * `VehiclePerformanceCard`… with different framing — one component, two
 * callers" (`This month`'s per-vehicle list and `Vehicles`' own list).
 * Read-only by construction — no action menu, no cost entry, nothing that
 * writes; the Review shell's own rule (§7.8: "no entry affordance
 * anywhere") is structural here, not a prop that could be forgotten.
 */
export function VehiclePerformanceCard({
  vehicle,
  myShareMinor,
  warning,
  onClick,
  className,
  rowsClassName,
}: VehiclePerformanceCardProps) {
  return (
    <button type="button" onClick={onClick} className="w-full self-start text-left">
      <Card className={cn("flex flex-col gap-2", className)}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-body font-medium text-ink-primary">{vehicle.registration}</span>
          {/* Profit is a derived net, never a single-direction fact — no
              border marker, the same "Net" line treatment TwoBalances gives
              its own net (never a raw receivable/payable). */}
          {vehicle.noEntriesYet ? (
            <NotAvailable reason="no entries yet" />
          ) : (
            <Money value={parse(vehicle.profitMinor)} />
          )}
        </div>
        {vehicle.noEntriesYet ? null : (
          <div className={cn("flex flex-col gap-2", rowsClassName)}>
            {/* §7.11/TwoBalances: "he owes you" (income, brand) vs "you owe
              him" (a cost, direction-payable) — the same 3px leading-border
              marker, not a colour on the figure itself (M-15). */}
            <div className="flex justify-between border-l-[3px] border-brand pl-2 text-body-sm text-ink-secondary">
              <span>Earned</span>
              <Money value={parse(vehicle.earnedMinor)} />
            </div>
            <div className="flex justify-between border-l-[3px] border-direction-payable pl-2 text-body-sm text-ink-secondary">
              <span>Spent</span>
              <Money value={parse(vehicle.costsMinor)} />
            </div>
            {myShareMinor !== undefined ? (
              <div className="flex justify-between text-body-sm text-ink-secondary">
                <span>My share</span>
                <Money value={parse(myShareMinor)} />
              </div>
            ) : null}
          </div>
        )}
        <LateFacts facts={vehicle.lateFacts} />
        {warning !== undefined ? (
          <div className="flex items-center gap-1 text-caption text-warning-ink">
            <AlertTriangle className="size-3.5" aria-hidden />
            <span>{warning}</span>
          </div>
        ) : null}
      </Card>
    </button>
  );
}

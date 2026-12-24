import { format, parse } from "@fleetsettle/shared";
import type { DriverViewDeposit, DriverViewDepositMovement } from "@fleetsettle/shared/schemas";
import type { ReactNode } from "react";
import { Money } from "../../components/Money.js";
import { Badge } from "../../design/primitives/Badge.js";
import { Card } from "../../design/primitives/Card.js";
import { formatPeriodLabel } from "../../lib/formatPeriodLabel.js";

/**
 * The shape both deposit reads share: the driver's view (`driverViewDepositSchema`)
 * and, since GAP-231, each of a customer's deposits (`customerDepositSchema`,
 * which extends it). Only these fields are read here.
 */
export type DepositCardDeposit = Pick<
  DriverViewDeposit,
  "id" | "status" | "heldMinor" | "movements"
>;

export interface DepositCardProps {
  /** `null` — no deposit at all ("No deposit held"). */
  deposit: DepositCardDeposit | null;
  /** Title for a finished deposit. The driver sees one deposit, so his reads "Last deposit"; a customer's list can hold several finished ones. */
  finishedTitle?: string;
  /** Present only where the viewer may correct a movement — never on his own read-only view. */
  onVoidMovement?: (movement: DriverViewDepositMovement) => void;
  /**
   * Which live movements get a Void button; all of them when absent. GAP-231
   * review: no Void is offered unless a screen can re-enter the corrected
   * movement afterwards, and the customer screen has no way to re-enter an
   * `applied` or `reduced` one.
   */
  canVoid?: (movement: DriverViewDepositMovement) => boolean;
  /** What tells this deposit apart from the others on the screen — added to each Void button's name so no two match. */
  voidLabelContext?: string;
  /** Lines under the caption — which lease, when it is due back. */
  details?: ReactNode;
  /** Buttons at the foot of the card. */
  actions?: ReactNode;
}

const DEPOSIT_MOVEMENT_LABEL: Record<DriverViewDepositMovement["movementType"], string> = {
  taken: "Taken",
  topped_up: "Top up",
  reduced: "Reduced",
  applied: "Applied",
  refunded: "Refunded",
  retained: "Retained",
};

/**
 * Second-round review of GAP-232: a finished deposit is labelled by how it
 * ended — always "Nothing held" in words, never a held figure — so where the
 * money went stays visible.
 */
const FINISHED_DEPOSIT_CAPTION: Record<"released" | "applied" | "retained", string> = {
  released: "Nothing held — paid back",
  applied: "Nothing held — applied to arrears",
  retained: "Nothing held — retained",
};

/**
 * The live movements that can truthfully be named as how a finished deposit
 * ended. `reduced` to nothing is money handed back too (ST-3: it ends the
 * deposit `released`). A finished deposit with none of these live — for
 * example one whose own `taken` was voided and whose opening balance was then
 * corrected, which leaves it `released` with no live movement at all — says
 * only "Nothing held", never that money was paid back, applied or retained
 * when nothing was.
 */
const ENDED_BY: Record<
  keyof typeof FINISHED_DEPOSIT_CAPTION,
  readonly DriverViewDepositMovement["movementType"][]
> = {
  released: ["refunded", "reduced"],
  applied: ["applied"],
  retained: ["retained"],
};

function isOpen(deposit: DepositCardDeposit): boolean {
  return deposit.status === "held" || deposit.status === "hold_window";
}

function depositCaption(deposit: DepositCardDeposit | null): string {
  if (deposit === null) return "No deposit held";
  if (deposit.status === "held" || deposit.status === "hold_window") {
    return "Still held, never income";
  }
  const caption = FINISHED_DEPOSIT_CAPTION[deposit.status];
  // A deposit marked finished with money still recorded in it is old data a
  // first-pass bug left behind — said plainly, never hidden.
  if (parse(deposit.heldMinor) > 0n) {
    return `${caption.replace("Nothing held — ", "Marked ")}, but money is still recorded in it — it needs correcting`;
  }
  const endedBy = ENDED_BY[deposit.status];
  const named = deposit.movements.some(
    (m) => m.voidedAt === null && endedBy.includes(m.movementType),
  );
  return named ? caption : "Nothing held";
}

function formatShortDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

/** Unique per movement on a screen: what, how much, when, and which deposit. */
function voidLabel(movement: DriverViewDepositMovement, context: string | undefined): string {
  const what = `${DEPOSIT_MOVEMENT_LABEL[movement.movementType]} Rs ${format(parse(movement.amountMinor))}`;
  const where = context === undefined ? "" : `, ${context}`;
  return `Void deposit movement: ${what} from ${formatShortDate(movement.occurredOn)}${where}`;
}

/**
 * One deposit: its held figure (only while open), how it stands in words,
 * and every movement — voided ones struck through with their reason, live
 * ones with a Void button when `onVoidMovement` is given. Extracted from
 * `DriverActivitySections` for GAP-231 so the customer screen shows a
 * customer's deposits in exactly the driver's words, not a copy of them.
 */
export function DepositCard({
  deposit,
  finishedTitle = "Last deposit",
  onVoidMovement,
  canVoid,
  voidLabelContext,
  details,
  actions,
}: DepositCardProps) {
  const open = deposit !== null && isOpen(deposit);
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-body text-ink-primary">
            {open || deposit === null ? "Held deposit" : finishedTitle}
          </p>
          <p className="text-caption text-ink-muted">{depositCaption(deposit)}</p>
          {details}
        </div>
        {/* A finished deposit is never shown as money held — only its history below. */}
        {open ? <Money value={parse(deposit.heldMinor)} /> : null}
      </div>
      {deposit !== null && deposit.movements.length > 0 ? (
        <div className="flex flex-col divide-y divide-line-soft border-t border-line-soft">
          {deposit.movements.map((movement) => {
            const voided = movement.voidedAt !== null;
            return (
              <div key={movement.id} className="flex flex-col gap-2 py-3 first:pt-3 last:pb-0">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p
                      className={
                        voided
                          ? "text-body text-ink-muted line-through"
                          : "text-body text-ink-primary"
                      }
                    >
                      {DEPOSIT_MOVEMENT_LABEL[movement.movementType]}
                    </p>
                    <p className="text-caption text-ink-muted">
                      {formatShortDate(movement.occurredOn)}
                      {movement.reason !== null ? <> · {movement.reason}</> : null}
                    </p>
                    {movement.belongsToPeriodStart !== null ? (
                      <Badge variant="neutral" className="mt-1">
                        Belongs to {formatPeriodLabel(movement.belongsToPeriodStart)}
                      </Badge>
                    ) : null}
                  </div>
                  <Money value={parse(movement.amountMinor)} />
                </div>
                {voided ? (
                  <p className="text-caption text-critical-ink">
                    Voided
                    {movement.voidedReason !== null ? <> · {movement.voidedReason}</> : null}
                  </p>
                ) : onVoidMovement !== undefined && (canVoid?.(movement) ?? true) ? (
                  <button
                    type="button"
                    className="min-h-tap rounded-sm border border-critical px-3 text-body text-critical-ink"
                    aria-label={voidLabel(movement, voidLabelContext)}
                    onClick={() => onVoidMovement(movement)}
                  >
                    Void
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
      {/* The card's own gap-3 (12px) plus mt-1 (4px): the actions sit 16px from
          the last movement's Void, the distance UI §5 asks beside a destructive target. */}
      {actions !== undefined && actions !== null ? <div className="mt-1">{actions}</div> : null}
    </Card>
  );
}

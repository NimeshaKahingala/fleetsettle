import { neverRan, parse, type BusinessDate } from "@fleetsettle/shared";
import type {
  CustomerDeposit,
  DriverViewDepositMovement,
  ListCustomerDepositsResponse,
} from "@fleetsettle/shared/schemas";
import { useState } from "react";
import { Card } from "../../design/primitives/Card.js";
import { Section } from "../../design/primitives/Section.js";
import { ReleaseDepositSheet } from "../home/ReleaseDepositSheet.js";
import { DepositCard } from "./DepositCard.js";
import { DepositMovementSheet } from "./DepositMovementSheet.js";
import { VoidDepositMovementSheet } from "./VoidDepositMovementSheet.js";
import { asItIsNow } from "../../lib/asItIsNow.js";
import { useDateAtOpening } from "../../lib/useBusinessToday.js";

export interface CustomerDepositsSectionProps {
  customerId: string;
  deposits: ListCustomerDepositsResponse;
  /** An archived customer's deposits are shown, never changed (INV-35: restore them first). */
  archived: boolean;
  today: BusinessDate;
}

/**
 * The movements a void here can be followed by entering again from this
 * screen: `taken`/`topped_up` by a top-up, `refunded`/`retained` by Settle.
 * No screen records an `applied` or `reduced` movement on a customer's
 * deposit — closure and release offer refund and retain, this card offers
 * only a top-up — so none should exist here, and one that does (written
 * through the API) has nothing on this screen to enter again: no Void
 * (GAP-231 review).
 */
const REENTERABLE: readonly DriverViewDepositMovement["movementType"][] = [
  "taken",
  "topped_up",
  "refunded",
  "retained",
];

function formatShortDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

const LEASE_STILL: Record<NonNullable<CustomerDeposit["lease"]>["status"], string> = {
  draft: "not started",
  active: "still running",
  closing: "being closed",
  closed: "closed",
};

function leaseLine(lease: NonNullable<CustomerDeposit["lease"]>): string {
  const span = neverRan(lease)
    ? `lease from ${formatShortDate(lease.startDate)}, cancelled before it started`
    : lease.status === "closed" && lease.endDate !== null
      ? `lease ${formatShortDate(lease.startDate)} to ${formatShortDate(lease.endDate)}`
      : `lease from ${formatShortDate(lease.startDate)}, ${LEASE_STILL[lease.status]}`;
  return `${lease.vehicleRegistration} · ${span}`;
}

/** What tells this deposit apart from the customer's others, for button names. */
function depositContext(deposit: CustomerDeposit): string | undefined {
  if (deposit.lease === null) return undefined;
  return `${deposit.lease.vehicleRegistration} lease from ${formatShortDate(deposit.lease.startDate)}`;
}

/**
 * Money is left in it and nothing else settles it: on hold after closure, or
 * back to held on a lease already closed out (a closure refund or retain
 * voided — B1). A `held` deposit on a lease still running or being closed
 * belongs to closure (F-2.6), never to this screen.
 */
function canSettle(deposit: CustomerDeposit): boolean {
  if (parse(deposit.heldMinor) <= 0n) return false;
  if (deposit.status === "hold_window") return true;
  return (
    deposit.status === "held" && deposit.leaseId !== null && deposit.lease?.status === "closed"
  );
}

const SECONDARY_ACTION =
  "min-h-tap flex-1 rounded-sm border border-transparent bg-surface-sunken px-3 text-body text-ink-primary";

/**
 * GAP-231: a customer's deposits — one per lease that took one — in the
 * driver screen's words (`DepositCard`), with the vehicle and lease dates
 * each belongs to.
 *
 * GAP-231 review: **no Void is offered unless this screen can enter the
 * corrected movement again afterwards, and no open deposit is left with no
 * way out.** Each open deposit can be topped up (how a voided handover amount
 * is entered again); one with money in it that only this screen can reach is
 * settled here — through closure's own settle step for a `held` deposit on a
 * closed-out lease, through the release step for one on hold.
 */
export function CustomerDepositsSection({
  customerId,
  deposits,
  archived,
  today,
}: Readonly<CustomerDepositsSectionProps>) {
  const party = { type: "customer", id: customerId } as const;
  const [voidTarget, setVoidTarget] = useState<{
    depositId: string;
    movement: DriverViewDepositMovement;
  } | null>(null);
  const [settleTapped, setSettleTarget] = useState<CustomerDeposit | null>(null);
  const settleTarget = asItIsNow(settleTapped, deposits, "id");
  const [topUpTarget, setTopUpTarget] = useState<string | null>(null);
  const topUpDate = useDateAtOpening(topUpTarget !== null, today);

  if (deposits.length === 0) {
    return (
      <Card>
        <p className="text-body text-ink-secondary">No deposit taken.</p>
      </Card>
    );
  }

  return (
    <>
      <Section
        title="Deposits"
        count={deposits.length}
        items={deposits.map((deposit) => {
          const context = depositContext(deposit);
          const named = (label: string) => (context === undefined ? label : `${label}, ${context}`);
          const open = deposit.status === "held" || deposit.status === "hold_window";
          return (
            <DepositCard
              key={deposit.id}
              deposit={deposit}
              finishedTitle="Past deposit"
              {...(context !== undefined ? { voidLabelContext: context } : {})}
              details={
                <>
                  {deposit.lease !== null ? (
                    <p className="text-caption text-ink-muted">{leaseLine(deposit.lease)}</p>
                  ) : null}
                  {deposit.status === "hold_window" && deposit.holdReleaseDate !== null ? (
                    <p className="text-caption text-ink-muted">
                      Due back {formatShortDate(deposit.holdReleaseDate)}
                    </p>
                  ) : null}
                </>
              }
              {...(archived
                ? {}
                : {
                    onVoidMovement: (movement: DriverViewDepositMovement) =>
                      setVoidTarget({ depositId: deposit.id, movement }),
                    canVoid: (movement: DriverViewDepositMovement) =>
                      REENTERABLE.includes(movement.movementType),
                    actions: open ? (
                      <div className="flex gap-2">
                        {canSettle(deposit) ? (
                          <button
                            type="button"
                            className={SECONDARY_ACTION}
                            aria-label={named("Settle deposit")}
                            onClick={() => setSettleTarget(deposit)}
                          >
                            Settle deposit
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className={SECONDARY_ACTION}
                          aria-label={named("Top up deposit")}
                          onClick={() => setTopUpTarget(deposit.id)}
                        >
                          Top up deposit
                        </button>
                      </div>
                    ) : null,
                  })}
            />
          );
        })}
      />
      <VoidDepositMovementSheet
        open={voidTarget !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) setVoidTarget(null);
        }}
        party={party}
        depositId={voidTarget?.depositId ?? null}
        movement={voidTarget?.movement ?? null}
      />
      {settleTarget !== null ? (
        <ReleaseDepositSheet
          open
          onOpenChange={(isOpen) => {
            if (!isOpen) setSettleTarget(null);
          }}
          depositId={settleTarget.id}
          heldMinor={parse(settleTarget.heldMinor)}
          heldFrom={["customer", party.id, "deposit"]}
          today={today}
          {...(settleTarget.status === "held" && settleTarget.leaseId !== null
            ? { settleThroughLeaseId: settleTarget.leaseId }
            : {})}
          retainHint="Anything you don't retain stays held, ready to refund from here."
        />
      ) : null}
      <DepositMovementSheet
        open={topUpTarget !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) setTopUpTarget(null);
        }}
        party={party}
        depositId={topUpTarget}
        obligations={[]}
        today={topUpDate}
        movementTypes={["topped_up"]}
      />
    </>
  );
}

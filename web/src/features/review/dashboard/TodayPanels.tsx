import { add, parse, ZERO, type Minor } from "@fleetsettle/shared";
import {
  ageingBucketSchema,
  type AgeingResponse,
  type CashPositionResponse,
  type DistributableCashResponse,
  type ReceivablesResponse,
} from "@fleetsettle/shared/schemas";
import { Money } from "../../../components/Money.js";
import { NotAvailable } from "../../../components/NotAvailable.js";
import { AGEING_BUCKET_LABEL } from "../../../lib/ageingBucket.js";
import { formatShortDate } from "../../../lib/formatShortDate.js";
import { PARTY_TYPE_LABEL } from "../../../lib/partyTypeLabel.js";
import type { QueryState } from "../../../lib/useQueryState.js";
import { PartyName } from "../../reports/PartyName.js";
import { AmountBar } from "../AmountBar.js";
import { axisOver } from "../compareMonths.js";
import { Lead, Line, Panel, PanelBody } from "./Panel.js";

/** A dashboard names the largest; the report lists them all. */
const LARGEST = 5;

const sum = (amounts: Minor[]) => amounts.reduce((total, amount) => add(total, amount), ZERO);

interface TodayPanelProps<T> {
  state: QueryState<T>;
  onOpen: () => void;
}

/** UC-74. The report lists largest first, and this keeps its order and its words. */
export function WhoOwesPanel({ state, onOpen }: TodayPanelProps<ReceivablesResponse>) {
  return (
    <Panel title="Who owes us" report={{ name: "Who owes us", open: onOpen }}>
      <PanelBody state={state} of="who owes us">
        {(rows) =>
          rows.length === 0 ? (
            <p className="text-body-sm text-ink-secondary">No one owes us anything.</p>
          ) : (
            <>
              <Lead label={rows.length === 1 ? "One owes us" : `${rows.length.toString()} owe us`}>
                <Money value={sum(rows.map((r) => parse(r.outstandingMinor)))} />
              </Lead>
              <div>
                {rows.slice(0, LARGEST).map((row) => (
                  <Line
                    key={`${row.partyType}-${row.partyId}`}
                    label={<PartyName value={row.partyName} type={row.partyType} />}
                    note={`${PARTY_TYPE_LABEL[row.partyType]} · oldest due ${formatShortDate(row.oldestDueOn)}`}
                  >
                    <Money value={parse(row.outstandingMinor)} />
                  </Line>
                ))}
              </div>
              {rows.length > LARGEST ? (
                <p className="text-caption text-ink-secondary">
                  The {LARGEST} largest. The report lists all {rows.length}.
                </p>
              ) : null}
            </>
          )
        }
      </PanelBody>
    </Panel>
  );
}

/** UC-78, added up by age across everyone. An age nobody is at is a real Rs 0. */
export function OverduePanel({ state, onOpen }: TodayPanelProps<AgeingResponse>) {
  const name = "Who is overdue, and by how long";
  return (
    <Panel title={name} report={{ name, open: onOpen }}>
      <PanelBody state={state} of="who is overdue">
        {(rows) => {
          if (rows.length === 0) {
            return <p className="text-body-sm text-ink-secondary">No one is overdue.</p>;
          }
          const ages = ageingBucketSchema.options.map((bucket) => ({
            bucket,
            amount: sum(
              rows.filter((r) => r.bucket === bucket).map((r) => parse(r.outstandingMinor)),
            ),
          }));
          const axis = axisOver(ages.map((a) => a.amount));
          return (
            <>
              <Lead label="Overdue">
                <Money
                  value={sum(ages.filter((a) => a.bucket !== "current").map((a) => a.amount))}
                />
              </Lead>
              <div>
                {ages.map(({ bucket, amount }) => (
                  <div
                    key={bucket}
                    className="flex min-h-10 items-center gap-3 border-b border-line-hairline text-body-sm last:border-b-0"
                  >
                    <span className="w-24 shrink-0 text-ink-secondary">
                      {AGEING_BUCKET_LABEL[bucket]}
                    </span>
                    <AmountBar value={amount} scale={axis.scale} className="min-w-0 flex-1" />
                    <span className="shrink-0 text-right" style={{ minWidth: axis.amountWidth }}>
                      <Money value={amount} cents={axis.cents} />
                    </span>
                  </div>
                ))}
              </div>
              <p className="text-caption text-ink-secondary">
                Aged from the day each amount was agreed to be settled. Current is not overdue yet.
              </p>
            </>
          );
        }}
      </PanelBody>
    </Panel>
  );
}

/** UC-109. Someone acts on this one by moving money, so it is the report's own figure or none (W-56). */
export function TakeOutPanel({ state, onOpen }: TodayPanelProps<DistributableCashResponse>) {
  const name = "What can we safely take out";
  const orNone = (minor: string | null) =>
    minor !== null ? (
      <Money value={parse(minor)} />
    ) : (
      <NotAvailable reason="a loan has no monthly instalment set" className="font-normal" />
    );
  return (
    <Panel title={name} report={{ name, open: onOpen }}>
      <PanelBody state={state} of="what we can safely take out">
        {(cash) => (
          <>
            <Lead label="Safe to take out">{orNone(cash.distributableMinor)}</Lead>
            <div>
              <Line label="Cash on hand and in bank">
                <Money value={parse(cash.cashOnHandMinor)} />
              </Line>
              <Line label="Less held as deposits">
                <Money value={parse(cash.depositsHeldMinor)} />
              </Line>
              <Line label="Less loan instalments due">{orNone(cash.loanInstalmentsDueMinor)}</Line>
            </div>
          </>
        )}
      </PanelBody>
    </Panel>
  );
}

/** UC-75. No total: the report gives none, and these need not add up to the cash on hand beside them. */
export function CashPanel({ state, onOpen }: TodayPanelProps<CashPositionResponse>) {
  const name = "Where is our cash";
  return (
    <Panel title={name} report={{ name, open: onOpen }}>
      <PanelBody state={state} of="the cash position">
        {(cash) => (
          <>
            <div>
              {cash.partners.map((p) => (
                <Line key={p.userId} label={p.displayName ?? "Unnamed partner"} note="Held">
                  <Money value={parse(p.heldMinor)} />
                </Line>
              ))}
              {cash.banked.map((b) => (
                <Line key={b.destination} label={b.destination} note="In this account">
                  <Money value={parse(b.heldMinor)} />
                </Line>
              ))}
              {cash.driverAdvances.map((a) => (
                <Line
                  key={a.driverId}
                  label={a.driverName ?? "Unnamed driver"}
                  note="With this driver, as an advance"
                >
                  <Money value={parse(a.outstandingMinor)} />
                </Line>
              ))}
              <Line label="Held as deposits" note="Not ours: to be given back">
                <Money value={parse(cash.depositsHeldMinor)} />
              </Line>
            </div>
            <p className="text-caption text-ink-secondary">
              These need not add up to the cash on hand: that also takes off what has been paid out
              to partners, and leaves out advances.
            </p>
          </>
        )}
      </PanelBody>
    </Panel>
  );
}

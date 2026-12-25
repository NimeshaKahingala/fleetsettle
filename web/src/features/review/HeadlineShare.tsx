import { NotAvailable } from "../../components/NotAvailable.js";
import { StatTile, type StatTileDelta } from "../../design/primitives/StatTile.js";
import { HeroMoney } from "./HeroMoney.js";
import { changeBetween, type Measure } from "./compareMonths.js";

export interface HeadlineShareProps {
  /** The same measure the All vehicles panel prints, so the two cannot disagree. */
  share: Measure;
  /** This month is still being recorded, so it is set against a whole one. */
  stillOpen: boolean;
  /** e.g. "November 2026"; read only when `share.previous` has a value. */
  previousMonth: string;
}

/**
 * §7.8's headline. Its change is left out entirely when there is nothing to
 * take a percentage of (§5.4, decided 7 Aug 2026): no earlier month, no share
 * held in either, or an earlier share of exactly zero.
 *
 * While the month is open the change carries no good or serious colour
 * (M-49): on the 5th nearly every share is far below last month's, and a
 * warning that is always lit warns of nothing.
 */
export function HeadlineShare({ share, stillOpen, previousMonth }: HeadlineShareProps) {
  const { current, previous } = share;
  const label = stillOpen ? "My share this month so far" : "My share this month";
  if ("missing" in current) {
    return (
      <StatTile
        label={label}
        value={<NotAvailable reason={current.missing} className="font-normal" />}
      />
    );
  }

  const against = stillOpen ? `vs all of ${previousMonth}` : "vs last month";
  const change =
    previous !== undefined && "value" in previous
      ? changeBetween(current.value, previous.value)
      : undefined;
  let delta: StatTileDelta | undefined;
  if (change !== undefined && change.direction !== "same" && change.percent !== null) {
    delta = {
      value: change.percent,
      direction: change.direction,
      label: against,
      ...(stillOpen ? {} : { sentiment: change.direction === "up" ? "good" : "serious" }),
    };
  }

  return (
    <StatTile
      label={label}
      size="hero"
      value={
        <>
          <HeroMoney value={current.value} />
          {/* In the value slot because StatTile's change always draws an arrow. */}
          {change?.direction === "same" ? (
            <span className="block text-caption font-normal text-ink-secondary">
              No change {against}
            </span>
          ) : null}
        </>
      }
      {...(delta !== undefined ? { delta } : {})}
    />
  );
}

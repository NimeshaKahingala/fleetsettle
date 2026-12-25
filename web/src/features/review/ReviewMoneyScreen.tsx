import { parse, type Minor } from "@fleetsettle/shared";
import type { PartnerSummaryResponse } from "@fleetsettle/shared/schemas";
import { useQuery } from "@tanstack/react-query";
import { Money } from "../../components/Money.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { Card } from "../../design/primitives/Card.js";
import { Screen } from "../../design/primitives/Screen.js";
import { StatTile } from "../../design/primitives/StatTile.js";
import { useApi } from "../../lib/ApiContext.js";
import { useMe } from "../../lib/useMe.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { AmountBar } from "./AmountBar.js";
import { HeroMoney } from "./HeroMoney.js";
import { axisOver, type Axis } from "./compareMonths.js";

/** `axis` draws the amount as a bar between label and figure from `lg` (M-49); the figure is the same element at every width. */
function Row({ label, value, axis }: { label: string; value: Minor; axis?: Axis }) {
  return (
    <div className="flex items-center justify-between border-b border-line-hairline py-2 last:border-b-0 @min-[54rem]:gap-4">
      <span className="text-body text-ink-secondary @min-[54rem]:w-36 @min-[54rem]:shrink-0">
        {label}
      </span>
      {axis !== undefined ? (
        <AmountBar
          value={value}
          scale={axis.scale}
          className="hidden min-w-0 flex-1 @min-[54rem]:block"
        />
      ) : null}
      <span
        className="contents text-right @min-[54rem]:block"
        style={{ minWidth: axis?.amountWidth }}
      >
        <Money value={value} />
      </span>
    </div>
  );
}

/**
 * B4-REPORTS-DESIGN.md §5.6: `GET /api/partner/{userId}` rendered
 * read-only, for the signed-in user's own id — the same data `This
 * month`'s "What I'm owed" row navigates into. `putIn`/`takenOut`/
 * `balanceMinor` are all-time; `earned` stays scoped to the named period
 * (GAP-74 added `balanceMinor` as a new all-time figure, it did not widen
 * `earned` itself) — captioned separately so an all-time figure and a
 * one-month figure never sit in the same column with nothing to tell them
 * apart, the quiet wrongness this product exists to avoid.
 */
export function ReviewMoneyScreen({ onBack }: { onBack?: () => void }) {
  const api = useApi();
  const me = useMe();

  const query = useQuery({
    queryKey: ["partner", me.userId],
    queryFn: () => api.get<PartnerSummaryResponse>(`/api/partner/${me.userId}`),
  });

  const state = useQueryState(query);

  const screenProps = {
    title: "My money",
    contentWidth: "wide" as const,
    ...(onBack !== undefined ? { onBack } : {}),
  };

  // GAP-101/GAP-90/F2: this is the screen the client half of F2 closes —
  // a revoked member's 404 (the server half's own fix) now renders as an
  // honest failure here, not an eternal spinner.
  if (state.kind === "error") {
    return (
      <Screen {...screenProps}>
        <QueryStateFailure error={state.error} retry={state.retry} of="your money" />
      </Screen>
    );
  }

  if (state.kind !== "ready") {
    return (
      <Screen {...screenProps}>
        <p className="text-body text-ink-muted">Loading…</p>
      </Screen>
    );
  }

  const data = state.data;
  const contributions = parse(data.putIn.contributionsMinor);
  const outOfPocket = parse(data.putIn.outOfPocketMinor);
  const payouts = parse(data.takenOut.payoutsMinor);
  const settlements = parse(data.takenOut.settlementsMinor);
  // One scale over the four all-time figures. "Earned" is one month's and
  // gets no bar: drawn beside these it would invite a comparison between a
  // month and a lifetime, the mix-up the two captions exist to prevent.
  const allTime = axisOver([contributions, outOfPocket, payouts, settlements]);

  return (
    <Screen {...screenProps}>
      <div className="@container">
        <div className="flex flex-col gap-4 @min-[54rem]:grid @min-[54rem]:grid-cols-3">
          <StatTile
            label="What I'm owed"
            value={<HeroMoney value={parse(data.balanceMinor)} />}
            size="hero"
            className="@min-[54rem]:col-start-1 @min-[54rem]:row-start-1"
          />

          {/* §7.11/TwoBalances: the same 3px leading-border direction marker
            — put in is money flowing from the partner to the business
            (direction-payable), taken out is the reverse (brand). */}
          <Card className="flex flex-col @min-[54rem]:col-span-2 @min-[54rem]:col-start-2 border-l-[3px] border-l-direction-payable">
            <h2 className="pb-2 text-label font-medium text-ink-secondary">Put in (all time)</h2>
            <Row label="Contributions" value={contributions} axis={allTime} />
            <Row label="Out of pocket" value={outOfPocket} axis={allTime} />
          </Card>

          <Card className="flex flex-col @min-[54rem]:col-span-2 @min-[54rem]:col-start-2 border-l-[3px] border-l-brand">
            <h2 className="pb-2 text-label font-medium text-ink-secondary">Taken out (all time)</h2>
            <Row label="Payouts" value={payouts} axis={allTime} />
            <Row label="Settlements" value={settlements} axis={allTime} />
          </Card>
          <p className="hidden text-caption text-ink-secondary @min-[54rem]:col-span-2 @min-[54rem]:col-start-2 @min-[54rem]:block">
            The bars under Put in and Taken out share one scale.
          </p>

          <Card className="flex flex-col @min-[54rem]:col-span-2 @min-[54rem]:col-start-2">
            <h2 className="pb-2 text-label font-medium text-ink-secondary">
              Earned ({data.period.periodStart} – {data.period.periodEnd})
            </h2>
            <Row label="Profit share" value={parse(data.earned.profitShareMinor)} />
            <Row label="Management fee" value={parse(data.earned.managementFeeMinor)} />
          </Card>

          <StatTile
            label="Holding (business cash in hand)"
            value={<Money value={parse(data.holdingMinor)} />}
            className="@min-[54rem]:col-start-1 @min-[54rem]:row-start-2"
          />
        </div>
      </div>
    </Screen>
  );
}

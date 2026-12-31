import { parse } from "@fleetsettle/shared";
import type { DepositReleaseRow } from "@fleetsettle/shared/schemas";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, HandCoins } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "../../components/EmptyState.js";
import { Money } from "../../components/Money.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { Badge } from "../../design/primitives/Badge.js";
import { Button } from "../../design/primitives/Button.js";
import { Card } from "../../design/primitives/Card.js";
import { Screen } from "../../design/primitives/Screen.js";
import { useApi } from "../../lib/ApiContext.js";
import { cn } from "../../lib/cn.js";
import { rowButtonFocus } from "../../lib/rowButtonFocus.js";
import { asItIsNow } from "../../lib/asItIsNow.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { ReleaseDepositSheet } from "./ReleaseDepositSheet.js";
import { useBusinessToday } from "../../lib/useBusinessToday.js";

export interface DepositReleasesScreenProps {
  onBack: () => void;
  /** Each row's own name/date opens the party who is owed the money back — a deposit is money you hold, never income (CLAUDE.md → Money). */
  onSelectParty: (partyType: "customer" | "driver", partyId: string) => void;
}

/** Matches `HomeScreen.tsx`'s own `formatShortDate` exactly — no year. This screen deliberately shows the same fields as Home's section, so showing the same date two different ways would be the one thing it must not do. */
function formatShortDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

/**
 * GAP-183: the bell's "Deposits to release" row had no destination. Home
 * already renders this same list as a section, so this screen deliberately
 * shows the same fields rather than inventing new ones — it exists to give
 * the bell row somewhere to go, and to be a stable place to link to, not to
 * tell the reader anything Home does not.
 *
 * Reads `GET /api/home/deposit-releases`, the same endpoint Home uses, so
 * the two can never disagree about which deposits are due back — with
 * `include=upcoming` (GAP-232 second-round review, 4c), because an early
 * release is allowed (F-2.7) and before this the only screen with a Release
 * action could not reach a deposit whose date had not come. Those sit in
 * their own group below the due ones, labelled "On hold, not due yet", with
 * the same Release action; Home's alert stays due-only.
 *
 * **A held deposit is money you hold, never income** — every figure here is
 * a liability. GAP-230, 13 Sept 2026, the owner's own answer on where the
 * release action lives: **this screen**, not the party's own detail screen —
 * a "Release" button beside each row opens `ReleaseDepositSheet` directly.
 * The row's name/date still opens the party, unchanged, for the movement
 * history a release adds to.
 */
export function DepositReleasesScreen({
  onBack,
  onSelectParty,
}: Readonly<DepositReleasesScreenProps>) {
  const api = useApi();
  // Third-round review of GAP-232: recomputed on every render, as Home,
  // the lease hub and the vehicle overview do — never a date fixed when the
  // app opened, or a session left open past midnight would keep a deposit
  // that has just come due under "On hold, not due yet".
  const today = useBusinessToday();
  const query = useQuery({
    // Its own key under the shared prefix: Home caches the due-only list at
    // `["home", "deposit-releases"]`, and `ReleaseDepositSheet` invalidates
    // that prefix, so both refresh after a release.
    queryKey: ["home", "deposit-releases", "with-upcoming"],
    queryFn: () => api.get<DepositReleaseRow[]>("/api/home/deposit-releases?include=upcoming"),
  });
  const state = useQueryState(query);
  const rows = query.data ?? [];
  // Business-date strings compare correctly as text (YYYY-MM-DD).
  const dueRows = rows.filter((r) => r.holdReleaseDate <= today);
  const upcomingRows = rows.filter((r) => r.holdReleaseDate > today);
  const [tapped, setReleasing] = useState<DepositReleaseRow | null>(null);
  const releasing = asItIsNow(tapped, rows, "depositId");

  function renderRow(row: DepositReleaseRow, due: boolean) {
    return (
      <Card
        key={row.depositId}
        accent={due ? "warning" : undefined}
        className="flex items-center gap-4"
      >
        <button
          type="button"
          onClick={() => {
            onSelectParty(row.partyType, row.partyId);
          }}
          className={cn(
            "flex min-w-0 min-h-tap flex-1 items-center gap-3 text-left",
            rowButtonFocus,
          )}
        >
          <HandCoins
            className={cn("size-5 shrink-0", due ? "text-warning-ink" : "text-ink-muted")}
            aria-hidden
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-title text-ink-primary">{row.partyName ?? "—"}</p>
            <p className="text-body-sm text-ink-muted">
              {due ? "Due back since" : "Due back"} {formatShortDate(row.holdReleaseDate)}
            </p>
          </div>
          <ChevronRight className="size-4 shrink-0 text-ink-muted" aria-hidden />
        </button>
        <div className="flex shrink-0 items-center gap-3">
          <div className="flex flex-col items-end gap-1">
            {due ? <Badge variant="warning">Due</Badge> : null}
            <Money value={parse(row.heldMinor)} />
          </div>
          <Button
            variant="outline"
            onClick={() => {
              setReleasing(row);
            }}
          >
            Release
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <Screen title="Deposits to release" onBack={onBack}>
      {state.kind === "error" ? (
        <QueryStateFailure error={state.error} retry={state.retry} of="deposits to release" />
      ) : null}

      {/* M-28/GAP-126: "nothing to release" is a real answer and must not be
          rendered while the read is still in flight — an empty list and an
          unresolved one are indistinguishable otherwise. */}
      {/* Third-round review: beside a non-empty "not due yet" group below,
          "Nothing to release" would be untrue — those can be released early. */}
      {state.kind === "ready" && dueRows.length === 0 ? (
        <EmptyState
          message={upcomingRows.length === 0 ? "Nothing to release" : "Nothing due back yet"}
          detail={
            upcomingRows.length === 0
              ? "No deposit is on hold."
              : "No held deposit has reached its release date."
          }
        />
      ) : null}

      {state.kind === "idle" || state.kind === "pending" ? (
        <p className="py-3 text-body-sm text-ink-muted">Loading…</p>
      ) : null}

      {dueRows.length > 0 ? (
        <div className="flex flex-col gap-3">{dueRows.map((row) => renderRow(row, true))}</div>
      ) : null}

      {upcomingRows.length > 0 ? (
        <section className="mt-6 flex flex-col gap-3" aria-labelledby="deposits-upcoming">
          <h2 id="deposits-upcoming" className="text-label font-medium text-ink-secondary">
            On hold, not due yet
          </h2>
          {upcomingRows.map((row) => renderRow(row, false))}
        </section>
      ) : null}

      {releasing !== null ? (
        <ReleaseDepositSheet
          open
          onOpenChange={(open) => {
            if (!open) setReleasing(null);
          }}
          depositId={releasing.depositId}
          heldMinor={parse(releasing.heldMinor)}
          heldFrom={["home", "deposit-releases", "with-upcoming"]}
          today={today}
        />
      ) : null}
    </Screen>
  );
}

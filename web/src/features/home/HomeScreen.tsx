import {
  asBusinessDate,
  businessToday,
  parse,
  type BusinessDate,
  type Minor,
} from "@fleetsettle/shared";
import type {
  ActiveDailyLeaseRow,
  DepositReleaseRow,
  InProgressTripRow,
  PaperworkWarningRow,
  ReceivableRow,
  UnconfirmedDayRecordRow,
} from "@fleetsettle/shared/schemas";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  Banknote,
  Bell,
  CalendarCheck,
  ChevronRight,
  Clock,
  HandCoins,
  Route,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { useRef, useState } from "react";
import { AlertStrip } from "../../components/AlertStrip.js";
import { EmptyState } from "../../components/EmptyState.js";
import { Money } from "../../components/Money.js";
import { NotAvailable } from "../../components/NotAvailable.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { Badge } from "../../design/primitives/Badge.js";
import { Card } from "../../design/primitives/Card.js";
import { Screen } from "../../design/primitives/Screen.js";
import { Section } from "../../design/primitives/Section.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { cn } from "../../lib/cn.js";
import { formatDayDate } from "../../lib/formatDayDate.js";
import { rowButtonFocus } from "../../lib/rowButtonFocus.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { PAPERWORK_DOC_TYPE_LABEL } from "../../lib/paperworkDocTypeLabel.js";
import { ConfirmDayCard } from "../daily/ConfirmDayCard.js";
import { ConfirmWeekGroupCard } from "../daily/ConfirmWeekGroupCard.js";
import { RecordedDaysCard } from "../daily/RecordedDaysCard.js";
import { KeepsHeight } from "./KeepsHeight.js";
import { todayPlaces, type TodayPlace } from "./todayPlaces.js";
import { daysOn, settledCount, type EarlierCard } from "./earlierDays.js";
import { homeLayoutClass, paneHasContent, waitingWorkBeside } from "./homeLayout.js";
import {
  UNCONFIRMED_DAYS_KEY,
  useEarlierDays,
  type EarlierDays,
  type Tapped,
} from "./useEarlierDays.js";

export interface HomeScreenProps {
  onSelectVehicle: (vehicleId: string) => void;
  /** Web-P7: item 7's own trips now have somewhere to go — `TripDetailScreen`. */
  onSelectTrip: (tripId: string) => void;
  /**
   * GAP-183: a rent-due or deposit-release row names the party it is owed by
   * or owed to, and each opens that party's own detail.
   *
   * Three types, not two — the compiler caught this: a receivable's
   * `partyType` can be `partner`, which lives at `/partners/$userId` rather
   * than under `/people`. A deposit release can only ever be a customer or a
   * driver, which is a narrower set and assignable to this one.
   */
  onSelectParty: (partyType: "customer" | "driver" | "partner", partyId: string) => void;
  /** GAP-183: the bell's "Deposits to release" row — the list screen this gap adds. */
  onOpenDepositReleases: () => void;
}

function formatShortDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

/**
 * GAP-138 (19 Aug 2026 live QA pass, F-1): a rent-due row's `oldestDueOn`
 * can be in the future — F-4/§7's "Rent due and overdue" deliberately lists
 * both — so "Due since" alone asserted a date that hadn't happened yet.
 * `BusinessDate` strings compare lexicographically (`YYYY-MM-DD`), the same
 * assumption `lease-closure.ts`'s own date comparisons already rely on.
 */
function dueLabel(oldestDueOn: string, today: BusinessDate): string {
  return oldestDueOn <= today
    ? `Due since ${formatShortDate(oldestDueOn)}`
    : `Due on ${formatShortDate(oldestDueOn)}`;
}

function formatDateRange(startDate: string, endDate: string): string {
  const start = formatShortDate(startDate);
  const end = formatShortDate(endDate);
  return start === end ? start : `${start}–${end}`;
}

function paperworkMessage(row: PaperworkWarningRow): string {
  const verb = row.isExpired ? "expired" : "expires";
  return `${row.subjectLabel} — ${PAPERWORK_DOC_TYPE_LABEL[row.docType]} ${verb} ${formatShortDate(row.expiryDate)}`;
}

function paperworkTitle(row: PaperworkWarningRow): string {
  return row.isExpired ? "Paperwork expired" : "Paperwork expires soon";
}

/**
 * GAP-183: bring a Home section into view for a bell row that summarises it.
 * `?.()` on the method as well as the ref — jsdom does not implement
 * `scrollIntoView`, and a navigation aid must never throw in a place a real
 * browser would simply scroll.
 */
function scrollSectionIntoView(ref: { current: HTMLDivElement | null }): void {
  ref.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
}

function sumMinor<T>(rows: T[], amount: (row: T) => string): Minor {
  return rows.reduce((sum, row) => sum + parse(amount(row)), 0n) as Minor;
}

function HomeSummaryItem({
  label,
  value,
  detail,
  icon: Icon,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  detail: string;
  icon: LucideIcon;
  tone?: "brand" | "warning" | "critical" | "good";
}) {
  const iconTone =
    tone === "critical"
      ? "text-critical-ink"
      : tone === "warning"
        ? "text-warning-ink"
        : tone === "good"
          ? "text-good-ink"
          : "text-brand-ink";

  return (
    <div className="flex min-w-28 flex-1 flex-col gap-1 px-3 py-3 sm:px-4">
      <div className="flex min-w-0 items-center gap-2">
        <Icon className={`size-4 shrink-0 ${iconTone}`} aria-hidden />
        <p className="min-w-0 truncate text-caption font-medium text-ink-secondary sm:text-label">
          {label}
        </p>
      </div>
      <div className="truncate text-body font-medium text-ink-primary sm:text-title">{value}</div>
      <p className="hidden text-caption text-ink-muted sm:block">{detail}</p>
    </div>
  );
}

const oneOfGroup = (day: UnconfirmedDayRecordRow): Tapped => ({
  key: day.id,
  days: [day],
  from: "group",
});

/** One card of "Earlier days": still to do, or recorded a moment ago and held in its place (M-50). */
function EarlierDaysCard({ card, earlier }: { card: EarlierCard; earlier: EarlierDays }) {
  const [first] = daysOn(card);
  if (first === undefined) return null;
  const tapped = { key: card.key, days: card.days };
  const labels = { vehicleLabel: first.vehicleRegistration, driverLabel: first.driverName };
  switch (card.kind) {
    case "day":
      return (
        <ConfirmDayCard
          {...labels}
          dailyLeaseId={first.dailyLeaseId}
          dateLabel={formatDayDate(first.businessDate)}
          today={asBusinessDate(first.businessDate)}
          elevated={false}
          onSending={(height) => earlier.onSending({ ...tapped, from: "day" }, height)}
          onFailed={(error) => {
            earlier.onFailed({ ...tapped, from: "day" }, error);
          }}
          onRecorded={(record) => earlier.onRecorded({ ...tapped, from: "day" }, record)}
        />
      );
    case "group":
      return (
        <ConfirmWeekGroupCard
          {...labels}
          dailyLeaseId={first.dailyLeaseId}
          group={card}
          oneDay={{
            open: earlier.open === first.dailyLeaseId,
            onOpenChange: (open) => {
              earlier.onOpen(open ? { dailyLeaseId: first.dailyLeaseId, days: card.listed } : null);
            },
            onSending: (day, height) => earlier.onSending(oneOfGroup(day), height),
            onFailed: (day, error) => {
              earlier.onFailed(oneOfGroup(day), error);
            },
            onRecorded: (day, record) => earlier.onRecorded(oneOfGroup(day), record),
          }}
          onSending={(height) => earlier.onSending({ ...tapped, from: "all" }, height)}
          onFailed={(error) => {
            earlier.onFailed({ ...tapped, from: "all" }, error);
          }}
          onRecorded={(recorded) => earlier.onRecorded({ ...tapped, from: "all" }, recorded)}
        />
      );
    case "recorded-group":
      return <RecordedDaysCard {...labels} confirmed={card.confirmed} minHeight={card.height} />;
  }
}

/**
 * §3.2's 1 / 2–3 / 4+ collapse. "Most-recently-used elevated" (2–3 case)
 * degrades to "first in a stable order elevated": nothing in this schema
 * tracks last-used-at yet (queries/dailyLease.ts's own comment on the
 * ordering it does have — registration, not recency). At 4+, the summary
 * row states vehicle count and total expected rather than the wireframe's
 * illustrative "N to confirm" — knowing how many of those are *already*
 * confirmed today would need each one's own day-record fetch, the same
 * bulk-status endpoint gap recorded for F-4.6 (bulk week-confirm).
 */
function TodayCards({
  leases,
  places,
  today,
  collapsed,
  onExpand,
  earlier,
}: {
  leases: ActiveDailyLeaseRow[];
  places: TodayPlace[];
  today: BusinessDate;
  collapsed: boolean;
  onExpand: () => void;
  earlier: EarlierDays;
}) {
  if (!collapsed) {
    return <TodayPlaces places={places} today={today} earlier={earlier} firstElevated />;
  }

  const totalExpected = leases.reduce(
    (sum, lease) => sum + parse(lease.dailyLeaseAmountMinor),
    0n,
  ) as Minor;

  return (
    <button type="button" className="w-full text-left" onClick={onExpand}>
      <Card className="flex items-center justify-between gap-4">
        <p className="text-title text-ink-primary">{leases.length} vehicles running today</p>
        <Money value={totalExpected} />
      </Card>
    </button>
  );
}

/** Day cards, each in a place that is never shorter than the card it had before (M-50). */
function TodayPlaces({
  places,
  today,
  earlier,
  firstElevated = false,
}: {
  places: TodayPlace[];
  today: BusinessDate;
  earlier: EarlierDays;
  firstElevated?: boolean;
}) {
  // Past midnight each card is replaced by the new day's, which has to be read
  // first. Blank cards meanwhile, or "Earlier days" would jump up under a tap.
  const [openedOn] = useState(today);
  return (
    <div className="flex flex-col gap-3">
      {places.map((place, index) => {
        const day = place.lease === null ? place.day : todayRow(place.lease, today);
        const tapped: Tapped = { key: day.id, days: [day], from: "day", ofToday: true };
        const height = place.lease === null ? undefined : place.height;
        return (
          <KeepsHeight
            key={place.lease === null && !firstElevated ? day.id : day.dailyLeaseId}
            day={day.businessDate}
            {...(height !== undefined ? { initialHeight: height } : {})}
          >
            <ConfirmDayCard
              // The date too: after midnight this is another day's card, and must not
              // carry over a half-entered amount or yesterday's recorded state (M-50).
              key={day.id}
              dailyLeaseId={day.dailyLeaseId}
              vehicleLabel={day.vehicleRegistration}
              driverLabel={day.driverName}
              dateLabel={formatDayDate(day.businessDate)}
              today={asBusinessDate(day.businessDate)}
              elevated={firstElevated && index === 0}
              keepsPlace={today !== openedOn || height !== undefined}
              onSending={(tappedHeight) => earlier.onSending(tapped, tappedHeight)}
              onFailed={(error) => {
                earlier.onFailed(tapped, error);
              }}
              onRecorded={(record) => earlier.onRecorded(tapped, record)}
            />
          </KeepsHeight>
        );
      })}
    </div>
  );
}

/** Today's card in the shape of a waiting day, which is what it becomes at midnight. */
const todayRow = (lease: ActiveDailyLeaseRow, today: BusinessDate): UnconfirmedDayRecordRow => ({
  id: `${lease.id}-${today}`,
  dailyLeaseId: lease.id,
  vehicleId: lease.vehicleId,
  vehicleRegistration: lease.vehicleRegistration,
  driverId: lease.driverId,
  driverName: lease.driverName,
  businessDate: today,
  expectedMinor: lease.dailyLeaseAmountMinor,
});

/**
 * §3.2's ordered stack, assembled from six independent reads — each section
 * renders the instant its own query resolves, never blocked on the
 * slowest one (item 3, the elevated card, is the most latency-sensitive
 * per U-1's "30-second day" and must not wait behind item 7). Item 1
 * (failed messages) stays absent: P14 is blocked and has no read endpoint.
 *
 * M-28/GAP-126: the empty state is a real answer, not the loading fallback.
 * A cold start can have all six lists still unresolved, which is not the
 * same thing as no work; only render "Nothing needs you today" after every
 * Home read has answered successfully and all six lists are genuinely empty.
 */

/**
 * M-36a: one row of the bell's summary sheet. A count, not a list — every
 * one of these can hold more than one item, so the row is a glance and the
 * full list lives elsewhere.
 *
 * **GAP-183: `onGo` makes that "elsewhere" reachable.** Three rows had a
 * destination and no way to reach it, which is worse than having none: the
 * sheet reads as a menu, and two of its entries did nothing. A row with a
 * destination renders as a real `<button>`; a row without one (paperwork,
 * trips in progress — each already tappable in its own Home section) stays
 * a plain `<div>`, so nothing announces an action it cannot perform.
 *
 * `min-h-tap` is M-1's 44px floor — the old `py-3` row was under it and
 * would not have met it as a tap target.
 *
 * **M-1's ≥8px separation is met by the container's `gap-2`, not waived
 * here.** The first draft of this comment argued a divided list was exempt
 * from that half of the rule; review pointed out that neither `CLAUDE.md`
 * nor `web/CLAUDE.md` carries such a carve-out, and it was right — inventing
 * one in a code comment is precisely the "route around it silently" the root
 * document forbids. The border between rows is now decoration on top of real
 * spacing rather than a substitute for it. None of these is destructive, so
 * the ≥16px case does not arise.
 */
function NeedsAttentionRow({
  icon: Icon,
  label,
  count,
  total,
  onGo,
}: {
  icon: LucideIcon;
  label: string;
  count: number;
  total?: Minor;
  onGo?: () => void;
}) {
  const body = (
    <>
      <div className="flex min-w-0 items-center gap-3">
        <Icon className="size-5 shrink-0 text-ink-secondary" aria-hidden />
        <span className="truncate text-body text-ink-primary">{label}</span>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="text-body-sm text-ink-muted">{count}</span>
        {total !== undefined ? <Money value={total} /> : null}
        {onGo !== undefined ? <ChevronRight className="size-4 text-ink-muted" aria-hidden /> : null}
      </div>
    </>
  );

  const shared = "flex w-full min-h-tap items-center justify-between gap-3 py-2 text-left";

  if (onGo === undefined) {
    return <div className={shared}>{body}</div>;
  }
  return (
    <button
      type="button"
      onClick={onGo}
      className={cn(shared, "active:bg-brand-wash", rowButtonFocus)}
    >
      {body}
    </button>
  );
}

export function HomeScreen({
  onSelectVehicle,
  onSelectTrip,
  onSelectParty,
  onOpenDepositReleases,
}: Readonly<HomeScreenProps>) {
  const api = useApi();
  const today = businessToday();
  const [bellOpen, setBellOpen] = useState(false);
  // GAP-183: "Earlier days" has no screen of its own — its full, already
  // interactive list is the Home section below. The bell closes and brings
  // that section into view rather than navigating away from it.
  const earlierDaysRef = useRef<HTMLDivElement | null>(null);
  // GAP-183, corrected after review: "Rent due" summarises *customers only*
  // (driver arrears show elsewhere on Home), while the receivables report
  // this row first pointed at lists every party type — so the figure on the
  // row could not match the screen it opened. It now goes to the section it
  // actually summarises, where the two agree by construction, which is the
  // same treatment "Earlier days" already had.
  const rentDueRef = useRef<HTMLDivElement | null>(null);

  const paperworkQuery = useQuery({
    queryKey: ["home", "paperwork-warnings"],
    queryFn: () => api.get<PaperworkWarningRow[]>("/api/home/paperwork-warnings"),
  });
  const activeLeasesQuery = useQuery({
    // GAP-349: a list for one day. The first draw after midnight asks for the
    // new day's, and the last one stays up while it is read (M-50).
    queryKey: ["daily-lease", "active", today],
    queryFn: () => api.get<ActiveDailyLeaseRow[]>("/api/daily-lease"),
    placeholderData: keepPreviousData,
  });
  const unconfirmedQuery = useQuery({
    queryKey: UNCONFIRMED_DAYS_KEY,
    queryFn: () => api.get<UnconfirmedDayRecordRow[]>("/api/day-record"),
  });
  const receivablesQuery = useQuery({
    queryKey: ["reports", "receivables"],
    queryFn: () => api.get<ReceivableRow[]>("/api/reports/receivables"),
  });
  const depositReleasesQuery = useQuery({
    queryKey: ["home", "deposit-releases"],
    queryFn: () => api.get<DepositReleaseRow[]>("/api/home/deposit-releases"),
  });
  const tripsQuery = useQuery({
    queryKey: ["trip", "in-progress"],
    queryFn: () => api.get<InProgressTripRow[]>("/api/trip"),
  });

  // GAP-101/M-28: each section still renders the instant its own read
  // resolves, unblocked by the others (this screen's own doc comment,
  // above) — but a *failed* read must not be indistinguishable from one
  // still pending. `?? []` alone can't tell "nothing yet" from "never
  // coming", which is exactly how this screen used to render "Nothing
  // needs you today" while the Worker was down and rent was overdue.
  const paperworkState = useQueryState(paperworkQuery);
  const activeLeasesState = useQueryState(activeLeasesQuery);
  const unconfirmedState = useQueryState(unconfirmedQuery);
  const receivablesState = useQueryState(receivablesQuery);
  const depositReleasesState = useQueryState(depositReleasesQuery);
  const tripsState = useQueryState(tripsQuery);

  const paperworkWarnings = paperworkQuery.data ?? [];
  const activeLeases = activeLeasesQuery.data ?? [];
  // What is drawn under "Earlier days" is `earlier.cards`, which keeps the
  // recorded ones in their place; every count reads `earlier.waiting` (M-50).
  const earlier = useEarlierDays(today, unconfirmedQuery.data);
  const [todayExpanded, setTodayExpanded] = useState(false);
  const todayCollapsed = activeLeases.length > 3 && !todayExpanded;
  const todayCards = todayPlaces(activeLeases, earlier.heldFromToday, todayCollapsed);
  // F-2.2's own territory is customer rent; the same receivables report also
  // carries driver arrears, which surface on the driver's own two-balance
  // screen (Web-P4), never duplicated here.
  const rentDue = (receivablesQuery.data ?? []).filter((row) => row.partyType === "customer");
  const depositReleases = depositReleasesQuery.data ?? [];
  const inProgressTrips = tripsQuery.data ?? [];
  const rentDueTotal = sumMinor(rentDue, (row) => row.outstandingMinor);
  const todayExpectedTotal = sumMinor(activeLeases, (row) => row.dailyLeaseAmountMinor);
  const depositReleaseTotal = sumMinor(depositReleases, (row) => row.heldMinor);

  const anySectionHasContent =
    paperworkWarnings.length > 0 ||
    activeLeases.length > 0 ||
    earlier.cards.length > 0 ||
    earlier.heldFromToday.length > 0 ||
    rentDue.length > 0 ||
    depositReleases.length > 0 ||
    inProgressTrips.length > 0;
  const anySectionErrored =
    paperworkState.kind === "error" ||
    activeLeasesState.kind === "error" ||
    unconfirmedState.kind === "error" ||
    receivablesState.kind === "error" ||
    depositReleasesState.kind === "error" ||
    tripsState.kind === "error";
  const allSectionsReady =
    paperworkState.kind === "ready" &&
    activeLeasesState.kind === "ready" &&
    unconfirmedState.kind === "ready" &&
    receivablesState.kind === "ready" &&
    depositReleasesState.kind === "ready" &&
    tripsState.kind === "ready";
  const nothingToday = !anySectionHasContent && !anySectionErrored && allSectionsReady;
  // §3.2's items 1–4 against 5–8: the order runs down one pane, then the other.
  const waitingBeside = waitingWorkBeside([
    { state: paperworkState, count: paperworkWarnings.length },
    { state: activeLeasesState, count: activeLeases.length },
    { state: unconfirmedState, count: earlier.cards.length + earlier.heldFromToday.length },
  ]);
  const hasWaitingWork = paneHasContent([
    { state: receivablesState, count: rentDue.length },
    { state: depositReleasesState, count: depositReleases.length },
    { state: tripsState, count: inProgressTrips.length },
  ]);

  // M-36a (21 Aug 2026): §3.2's items 1/2/4–7, never item 3 — `activeLeases`
  // (today's own elevated card) is deliberately excluded from every one of
  // these three. Item 1 (failed messages) has no query yet — P14 is
  // deferred — so it contributes nothing today and nothing here needs to
  // change once it does; a new source just joins this same list.
  const badgeSourceStates = [
    paperworkState,
    unconfirmedState,
    receivablesState,
    depositReleasesState,
    tripsState,
  ];
  const badgeAllReady = badgeSourceStates.every((s) => s.kind === "ready");
  const badgeHasError = badgeSourceStates.some((s) => s.kind === "error");
  const badgeCount =
    paperworkWarnings.length +
    earlier.waiting +
    rentDue.length +
    depositReleases.length +
    inProgressTrips.length;
  // M-28/W-56: no badge while any source is still loading — not a badge
  // reading zero — and a failed source marks "unknown" rather than folding
  // silently into a number that would then be confidently wrong.
  const bellBadge = badgeHasError
    ? ("unknown" as const)
    : badgeAllReady && badgeCount > 0
      ? badgeCount
      : undefined;

  return (
    <>
      <Screen
        title="Home"
        contentWidth="wide"
        action={{
          label: "What needs attention",
          icon: Bell,
          onClick: () => setBellOpen(true),
          ...(bellBadge !== undefined ? { badge: bellBadge } : {}),
        }}
      >
        <div className={homeLayoutClass(waitingBeside)}>
          {/* The empty message is centred across the page; it has no button to keep in place. */}
          <div className={cn("flex min-w-0 flex-col gap-4", nothingToday && "lg:col-span-2")}>
            {nothingToday ? (
              <EmptyState message="Nothing needs you today" detail={formatDayDate(today)} />
            ) : null}
            {!anySectionHasContent && !anySectionErrored && !allSectionsReady ? (
              <p className="p-4 text-body-sm text-ink-muted">Loading…</p>
            ) : null}

            <div className="flex flex-col gap-2">
              {paperworkState.kind === "error" ? (
                <QueryStateFailure
                  error={paperworkState.error}
                  retry={paperworkState.retry}
                  of="paperwork warnings"
                />
              ) : null}
              {paperworkWarnings.map((row) => (
                <AlertStrip
                  key={`${row.subjectType}-${row.subjectId}-${row.docType}`}
                  severity={row.isExpired ? "critical" : "warning"}
                  icon={TriangleAlert}
                  {...(row.subjectType === "vehicle"
                    ? {
                        action: {
                          label: "View vehicle",
                          onClick: () => onSelectVehicle(row.subjectId),
                        },
                      }
                    : {})}
                >
                  <span className="flex flex-col gap-0.5">
                    <span className="font-medium">{paperworkTitle(row)}</span>
                    <span>{paperworkMessage(row)}</span>
                  </span>
                </AlertStrip>
              ))}
            </div>

            {anySectionHasContent ? (
              <Card className="flex flex-wrap divide-x divide-line-hairline p-0">
                <HomeSummaryItem
                  label="Rent due"
                  icon={Banknote}
                  tone={
                    receivablesState.kind === "error"
                      ? "warning"
                      : rentDue.length > 0
                        ? "critical"
                        : "good"
                  }
                  value={
                    receivablesState.kind === "error" ? (
                      <NotAvailable reason="read failed" className="text-body-sm" />
                    ) : receivablesState.kind !== "ready" ? (
                      <NotAvailable reason="loading" className="text-body-sm" />
                    ) : (
                      <Money value={rentDueTotal} />
                    )
                  }
                  detail={
                    receivablesState.kind === "error"
                      ? "Needs retry"
                      : receivablesState.kind !== "ready"
                        ? "Loading"
                        : `${rentDue.length.toString()} customer ${rentDue.length === 1 ? "balance" : "balances"}`
                  }
                />
                <HomeSummaryItem
                  label="Trips"
                  icon={Route}
                  tone={
                    tripsState.kind === "error"
                      ? "warning"
                      : inProgressTrips.length > 0
                        ? "brand"
                        : "good"
                  }
                  value={
                    tripsState.kind === "error" ? (
                      <NotAvailable reason="read failed" className="text-body-sm" />
                    ) : tripsState.kind !== "ready" ? (
                      <NotAvailable reason="loading" className="text-body-sm" />
                    ) : (
                      <span className="tabular-nums">{inProgressTrips.length}</span>
                    )
                  }
                  detail={
                    tripsState.kind === "error"
                      ? "Needs retry"
                      : tripsState.kind !== "ready"
                        ? "Loading"
                        : "Open trip containers"
                  }
                />
                <HomeSummaryItem
                  label="Expected"
                  icon={CalendarCheck}
                  tone={
                    activeLeasesState.kind === "error"
                      ? "warning"
                      : activeLeases.length > 0
                        ? "brand"
                        : "good"
                  }
                  value={
                    activeLeasesState.kind === "error" ? (
                      <NotAvailable reason="read failed" className="text-body-sm" />
                    ) : activeLeasesState.kind !== "ready" ? (
                      <NotAvailable reason="loading" className="text-body-sm" />
                    ) : (
                      <Money value={todayExpectedTotal} />
                    )
                  }
                  detail={
                    activeLeasesState.kind === "error"
                      ? "Needs retry"
                      : activeLeasesState.kind !== "ready"
                        ? "Loading"
                        : `${activeLeases.length.toString()} ${activeLeases.length === 1 ? "vehicle" : "vehicles"} today`
                  }
                />
              </Card>
            ) : null}

            <div className="flex flex-col gap-4">
              {activeLeasesState.kind === "error" ? (
                <QueryStateFailure
                  error={activeLeasesState.error}
                  retry={activeLeasesState.retry}
                  of="today's vehicles"
                />
              ) : null}
              {activeLeases.length > 0 ? (
                <TodayCards
                  leases={activeLeases}
                  places={todayCards.places}
                  today={today}
                  collapsed={todayCollapsed}
                  onExpand={() => {
                    setTodayExpanded(true);
                  }}
                  earlier={earlier}
                />
              ) : null}

              {/* Reuses ConfirmDayCard verbatim for a past date. F-4.3/GAP-2 landed
            a daily lease's own effective-dated rate history, so a date here
            can now genuinely differ from the lease's CURRENT rate — but
            ConfirmDayCard's own `expectedMinor` derivation already prefers
            the already-materialised `open` row's own figure over the
            lease's current rate, and every row this section lists is
            already `state = 'open'` by definition (`listUnconfirmedDayRecordsForBusiness`'s
            own filter). `changeDailyLeaseRate`'s own `repriceFutureOpenDayRecords`
            keeps that figure correct across a rate change, so no
            date-aware lookup was needed here after all — only the write
            side (domain/dailyLease.ts) had to change. */}
              {unconfirmedState.kind === "error" ? (
                <QueryStateFailure
                  error={unconfirmedState.error}
                  retry={unconfirmedState.retry}
                  of="earlier unconfirmed days"
                />
              ) : null}
              {earlier.cards.length > 0 ? (
                // GAP-183: the bell's "Earlier days" row scrolls here rather
                // than navigating — this section is already the full,
                // interactive list (each card confirms a day), so there is
                // nowhere better to send someone.
                <div ref={earlierDaysRef} className="scroll-mt-4">
                  <Section
                    title="Earlier days"
                    count={earlier.waiting}
                    // Never less than the card whose sheet is open: it would go with it.
                    maxVisible={Math.max(
                      3 + settledCount(earlier.cards),
                      earlier.cards.findIndex((card) => card.key === earlier.open) + 1,
                    )}
                    items={earlier.cards.map((card) => (
                      <EarlierDaysCard key={card.key} card={card} earlier={earlier} />
                    ))}
                  />
                </div>
              ) : null}
              {todayCards.after.length > 0 ? (
                <TodayPlaces places={todayCards.after} today={today} earlier={earlier} />
              ) : null}
            </div>
          </div>

          {hasWaitingWork ? (
            <aside className="flex flex-col gap-4" aria-label="Waiting work">
              {receivablesState.kind === "error" ? (
                <QueryStateFailure
                  error={receivablesState.error}
                  retry={receivablesState.retry}
                  of="rent due"
                />
              ) : null}
              {rentDue.length > 0 ? (
                <div ref={rentDueRef} className="scroll-mt-4">
                  <Section
                    title="Rent due"
                    count={rentDue.length}
                    total={<Money value={rentDueTotal} />}
                    items={rentDue.map((row) => (
                      <button
                        key={row.partyId}
                        type="button"
                        onClick={() => {
                          onSelectParty(row.partyType, row.partyId);
                        }}
                        className={cn("min-h-tap w-full text-left", rowButtonFocus)}
                      >
                        <Card accent="critical" className="flex items-center justify-between gap-4">
                          <div className="flex min-w-0 items-center gap-3">
                            <Banknote className="size-5 shrink-0 text-critical-ink" aria-hidden />
                            <div className="min-w-0">
                              <p className="truncate text-title text-ink-primary">
                                {row.partyName ?? "—"}
                              </p>
                              <p className="text-body-sm text-ink-muted">
                                {dueLabel(row.oldestDueOn, today)}
                              </p>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <div className="flex flex-col items-end gap-1">
                              <Badge variant="critical">Due</Badge>
                              <Money value={parse(row.outstandingMinor)} />
                            </div>
                            <ChevronRight className="size-4 text-ink-muted" aria-hidden />
                          </div>
                        </Card>
                      </button>
                    ))}
                  />
                </div>
              ) : null}

              {depositReleasesState.kind === "error" ? (
                <QueryStateFailure
                  error={depositReleasesState.error}
                  retry={depositReleasesState.retry}
                  of="deposits to release"
                />
              ) : null}
              {depositReleases.length > 0 ? (
                <Section
                  title="Deposits to release"
                  count={depositReleases.length}
                  total={<Money value={depositReleaseTotal} />}
                  items={depositReleases.map((row) => (
                    <button
                      key={row.depositId}
                      type="button"
                      onClick={() => {
                        onSelectParty(row.partyType, row.partyId);
                      }}
                      className={cn("min-h-tap w-full text-left", rowButtonFocus)}
                    >
                      <Card accent="warning" className="flex items-center justify-between gap-4">
                        <div className="flex min-w-0 items-center gap-3">
                          <HandCoins className="size-5 shrink-0 text-warning-ink" aria-hidden />
                          <div className="min-w-0">
                            <p className="truncate text-title text-ink-primary">
                              {row.partyName ?? "—"}
                            </p>
                            <p className="text-body-sm text-ink-muted">
                              Due back since {formatShortDate(row.holdReleaseDate)}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <div className="flex flex-col items-end gap-1">
                            <Badge variant="warning">Release</Badge>
                            <Money value={parse(row.heldMinor)} />
                          </div>
                          <ChevronRight className="size-4 text-ink-muted" aria-hidden />
                        </div>
                      </Card>
                    </button>
                  ))}
                />
              ) : null}

              {tripsState.kind === "error" ? (
                <QueryStateFailure
                  error={tripsState.error}
                  retry={tripsState.retry}
                  of="trips in progress"
                />
              ) : null}
              {inProgressTrips.length > 0 ? (
                <Section
                  title="Trips in progress"
                  count={inProgressTrips.length}
                  items={inProgressTrips.map((row) => (
                    <button
                      key={row.id}
                      type="button"
                      onClick={() => onSelectTrip(row.id)}
                      className="w-full text-left"
                    >
                      <Card accent="brand" className="flex items-center justify-between gap-4">
                        <div className="flex min-w-0 items-center gap-3">
                          <Route className="size-5 shrink-0 text-brand-ink" aria-hidden />
                          <div className="min-w-0">
                            <p className="truncate text-title text-ink-primary">
                              {row.vehicleRegistration}
                            </p>
                            <p className="text-body-sm text-ink-muted">
                              {row.destination ?? "No destination recorded"} ·{" "}
                              {formatDateRange(row.startDate, row.endDate)}
                            </p>
                          </div>
                        </div>
                        <Badge variant="brand" className="shrink-0 whitespace-nowrap">
                          Open
                        </Badge>
                      </Card>
                    </button>
                  ))}
                />
              ) : null}
            </aside>
          ) : null}
        </div>
      </Screen>
      <Sheet
        open={bellOpen}
        onOpenChange={setBellOpen}
        title="What needs attention"
        showsFrom={[
          ["home", "paperwork-warnings"],
          UNCONFIRMED_DAYS_KEY,
          ["reports", "receivables"],
          ["home", "deposit-releases"],
          ["trip", "in-progress"],
        ]}
        description={
          badgeHasError
            ? "Some of this couldn't load. Close this and press retry on the home screen."
            : "A summary of what needs your attention. Close this and scroll for the full list."
        }
      >
        {/* M-1: `gap-2` is the ≥8px between interactive rows — load-bearing
            since GAP-183 made three of these real buttons. */}
        <div className="flex flex-col gap-2">
          {paperworkWarnings.length > 0 ? (
            <NeedsAttentionRow
              icon={TriangleAlert}
              label="Paperwork"
              count={paperworkWarnings.length}
            />
          ) : null}
          {earlier.waiting > 0 ? (
            <NeedsAttentionRow
              icon={Clock}
              label="Earlier days"
              count={earlier.waiting}
              onGo={() => {
                setBellOpen(false);
                scrollSectionIntoView(earlierDaysRef);
              }}
            />
          ) : null}
          {rentDue.length > 0 ? (
            <NeedsAttentionRow
              icon={Banknote}
              label="Rent due"
              count={rentDue.length}
              total={rentDueTotal}
              onGo={() => {
                setBellOpen(false);
                scrollSectionIntoView(rentDueRef);
              }}
            />
          ) : null}
          {depositReleases.length > 0 ? (
            <NeedsAttentionRow
              icon={HandCoins}
              label="Deposits to release"
              count={depositReleases.length}
              total={depositReleaseTotal}
              onGo={() => {
                setBellOpen(false);
                onOpenDepositReleases();
              }}
            />
          ) : null}
          {inProgressTrips.length > 0 ? (
            <NeedsAttentionRow
              icon={Route}
              label="Trips in progress"
              count={inProgressTrips.length}
            />
          ) : null}
          {badgeAllReady && badgeCount === 0 && !badgeHasError ? (
            <p className="py-3 text-body-sm text-ink-muted">Nothing needs you today.</p>
          ) : null}
        </div>
      </Sheet>
    </>
  );
}

import { format, parse, type BusinessDate } from "@fleetsettle/shared";
import type {
  ExpenseListRow,
  IncidentResponse,
  LeaseDayExceptionResponse,
  SessionResponse,
  VehicleDailyLeaseHistoryRow,
  VehicleDocumentResponse,
  VehicleLeaseHistoryRow,
  VehicleResponse,
} from "@fleetsettle/shared/schemas";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArchiveRestore,
  CalendarDays,
  CalendarOff,
  CalendarPlus,
  ChevronRight,
  FileText,
  History,
  Landmark,
  MoreVertical,
  Pencil,
  PiggyBank,
  Receipt,
  RefreshCw,
  Route,
  TriangleAlert,
  UserRound,
  Wrench,
} from "lucide-react";
import { useState } from "react";
import { AlertStrip } from "../../components/AlertStrip.js";
import { Can } from "../../components/Can.js";
import { NotAvailable } from "../../components/NotAvailable.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { Timeline, type TimelineEntry } from "../../components/Timeline.js";
import { ExpenseCostSection } from "../costs/ExpenseCostSection.js";
import { RecordExpenseSheet } from "../costs/RecordExpenseSheet.js";
import { ReportIncidentSheet } from "../incidents/ReportIncidentSheet.js";
import { ActionSheet, type ActionSheetAction } from "../../design/primitives/ActionSheet.js";
import { Badge } from "../../design/primitives/Badge.js";
import { Button } from "../../design/primitives/Button.js";
import { Card } from "../../design/primitives/Card.js";
import { DialogConfirmFooter } from "../../design/primitives/Dialog.js";
import { EntityAvatar } from "../../design/primitives/EntityAvatar.js";
import { Screen } from "../../design/primitives/Screen.js";
import { Section } from "../../design/primitives/Section.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { can } from "../../lib/capabilities.js";
import { resolveSelectedMembership } from "../../lib/selectedMembership.js";
import { ARRANGEMENT_BADGE_VARIANT, ARRANGEMENT_LABEL } from "../../lib/arrangementLabel.js";
import {
  INCIDENT_STATUS_BADGE_VARIANT,
  INCIDENT_STATUS_LABEL,
} from "../../lib/incidentStatusLabel.js";
import { asItIsNow } from "../../lib/asItIsNow.js";
import { stateOfQuery, useQueryState } from "../../lib/useQueryState.js";
import { VEHICLE_DOC_TYPE_LABEL } from "../../lib/vehicleDocumentLabel.js";
import { VEHICLE_LIFECYCLE_LABEL, VEHICLE_LIFECYCLE_VARIANT } from "../../lib/vehicleLifecycle.js";
import { ChangeVehicleArrangementSheet } from "./ChangeVehicleArrangementSheet.js";
import { ChangeDailyLeaseDriverSheet } from "./ChangeDailyLeaseDriverSheet.js";
import { ChangeDailyLeaseRateSheet } from "./ChangeDailyLeaseRateSheet.js";
import { EntityHistorySheet } from "../history/EntityHistorySheet.js";
import { EditVehicleSheet } from "./EditVehicleSheet.js";
import { EndDailyLeaseSheet } from "./EndDailyLeaseSheet.js";
import { agreedAmountOn, agreedAmounts } from "./dailyLeaseAmounts.js";
import {
  canBeEnded,
  dailyLeasesKey,
  readingOf,
  skipsKey,
  unendedDailyLeases,
} from "./dailyLeaseChoice.js";
import { MarkVehicleUnavailableSheet } from "./MarkVehicleUnavailableSheet.js";
import { RecordVehicleLoanSheet } from "./RecordVehicleLoanSheet.js";
import { RenewVehicleDocumentSheet } from "./RenewVehicleDocumentSheet.js";
import { SetServiceIntervalSheet } from "./SetServiceIntervalSheet.js";
import { SkipDailyLeaseDaySheet } from "./SkipDailyLeaseDaySheet.js";
import { VehicleLoanSection } from "./VehicleLoanSection.js";
import { VoidLeaseDayExceptionSheet } from "./VoidLeaseDayExceptionSheet.js";
import { useBusinessToday } from "../../lib/useBusinessToday.js";

export interface VehicleOverviewScreenProps {
  vehicleId: string;
  onBack: () => void;
  onViewCalendar: () => void;
  /** History's own tap-through (Web-P6b) — daily-lease entries have no hub screen yet, so only a lease entry passes `onClick` (below). */
  onSelectLease: (leaseId: string) => void;
  /** Incidents section's own tap-through (Web-P8a) — also where a just-reported incident lands, from `ReportIncidentSheet`'s own `onCreated`. */
  onSelectIncident: (incidentId: string) => void;
  /** F-1.7 (B10) — offered only for a vehicle that could actually take one; see `vehicleActions` below. */
  onStartDailyLease: () => void;
  /** GAP-97 — the mirror of B10's own finding: booking works from the calendar and Quick Add, but not from the one screen where a manager is already looking at this vehicle. Offered on every vehicle in use, whatever its arrangement (GAP-158 reversed the old arrangement-B/C-only gate) — a trip is arbitrated by occupancy on the requested dates, never by this vehicle's own standing arrangement, so there is no classification that rules it out up front. */
  onBookTrip: () => void;
}

function formatShortDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

/**
 * GAP-315/F-4.3: the amount in force, then any agreed from a later day, each
 * with the day it starts. Both are measured against one date, the device's own
 * business today: on a screen left open past midnight an amount that begins on
 * the new day moves from the second part to the first. The row's own figure is
 * the amount on the day it was read, so it is only the fallback.
 */
function dailyLeaseAmounts(row: VehicleDailyLeaseHistoryRow, today: BusinessDate): string {
  const perDay = (amountMinor: string) => `Rs ${format(parse(amountMinor))}/day`;
  // Only ever one of its own days: the last of one that has ended, the first of one not begun.
  const lastOrToday = row.effectiveTo !== null && row.effectiveTo < today ? row.effectiveTo : today;
  const shownFor = row.effectiveFrom > lastOrToday ? row.effectiveFrom : lastOrToday;
  const inForce = agreedAmountOn(row, shownFor) ?? row;
  return [
    perDay(inForce.dailyLeaseAmountMinor),
    ...agreedAmounts(row)
      .filter((agreed) => agreed.effectiveFrom > shownFor)
      .map(
        (agreed) =>
          `${perDay(agreed.dailyLeaseAmountMinor)} from ${formatShortDate(agreed.effectiveFrom)}`,
      ),
  ].join(", then ");
}

/**
 * Web-P5's history tab: arrangement-A and -B periods merged into one
 * chronological list — `Timeline`'s own shape (who, when, what) already
 * fits an arrangement period without a new component. Web-P6b makes a
 * lease entry tappable, onto its own `/leases/:id` hub (§3.3); a
 * daily-lease entry stays a plain row — there is no daily-lease hub yet to
 * send it to.
 */
function buildHistoryEntries(
  leases: VehicleLeaseHistoryRow[],
  dailyLeases: VehicleDailyLeaseHistoryRow[],
  today: BusinessDate,
  onSelectLease: (leaseId: string) => void,
): TimelineEntry[] {
  const leaseEntries = leases.map((row) => ({
    key: `lease-${row.id}`,
    who: row.customerName,
    whenLabel: `${formatShortDate(row.startDate)} – ${row.endDate !== null ? formatShortDate(row.endDate) : "ongoing"}`,
    description: `Lease out · Rs ${format(parse(row.rentAmountMinor))}/month`,
    sortDate: row.startDate,
    onClick: () => onSelectLease(row.id),
  }));
  const dailyLeaseEntries = dailyLeases.map((row) => ({
    key: `daily-lease-${row.id}`,
    who: row.driverName,
    whenLabel: `${formatShortDate(row.effectiveFrom)} – ${row.effectiveTo !== null ? formatShortDate(row.effectiveTo) : "ongoing"}`,
    description: `Daily lease · ${dailyLeaseAmounts(row, today)}`,
    sortDate: row.effectiveFrom,
  }));

  return [...leaseEntries, ...dailyLeaseEntries]
    .sort((a, b) => (a.sortDate < b.sortDate ? 1 : -1))
    .map(({ sortDate: _sortDate, ...entry }) => entry);
}

/**
 * F-1.1's overview — §3.3's `/vehicles/:id`. Registration, type, current
 * arrangement, plus Web-P5's paperwork/costs/history sections — each reads
 * independently and simply doesn't render when empty (the same convention
 * `HomeScreen` already uses per-section, not an overall empty state, since
 * the overview `Card` above always has real content). The `calendar` tab
 * (F-1.5, UI §7.6) is its own screen and route, reached via `Screen`'s one
 * contextual app-bar action (§4.2) rather than a section here.
 */
export function VehicleOverviewScreen({
  vehicleId,
  onBack,
  onViewCalendar,
  onSelectLease,
  onSelectIncident,
  onStartDailyLease,
  onBookTrip,
}: VehicleOverviewScreenProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const today = useBusinessToday();
  const [actionsOpen, setActionsOpen] = useState(false);
  const [reportIncidentOpen, setReportIncidentOpen] = useState(false);
  const [recordExpenseOpen, setRecordExpenseOpen] = useState(false);
  const [renewPaperworkOpen, setRenewPaperworkOpen] = useState(false);
  const [changeArrangementOpen, setChangeArrangementOpen] = useState(false);
  const [changeDailyLeaseDriverOpen, setChangeDailyLeaseDriverOpen] = useState(false);
  const [skipDailyLeaseDayOpen, setSkipDailyLeaseDayOpen] = useState(false);
  const [endDailyLeaseOpen, setEndDailyLeaseOpen] = useState(false);
  const [changeDailyLeaseRateOpen, setChangeDailyLeaseRateOpen] = useState(false);
  const [voidLeaseDayExceptionOpen, setVoidLeaseDayExceptionOpen] = useState(false);
  const [serviceIntervalOpen, setServiceIntervalOpen] = useState(false);
  const [markUnavailableOpen, setMarkUnavailableOpen] = useState(false);
  const [archiveVehicleOpen, setArchiveVehicleOpen] = useState(false);
  const [recordLoanOpen, setRecordLoanOpen] = useState(false);
  const [editVehicleOpen, setEditVehicleOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const session = queryClient.getQueryData<SessionResponse>(["session"]);
  const selectedRole = session !== undefined ? resolveSelectedMembership(session)?.role : undefined;
  // GAP-238/F-12.1: recording a loan is `manageVehicleLoans` (owners only),
  // the Worker's own gate — absent for a manager, never disabled (M-22).
  const canRecordLoan = selectedRole !== undefined && can(selectedRole, "manageVehicleLoans");
  // GAP-239: the same `manageEntities` gate `PATCH /api/vehicle/{id}` checks —
  // `<Can>`'s own rule (absent, never disabled) for an action-sheet entry.
  const canEditDetails = selectedRole !== undefined && can(selectedRole, "manageEntities");
  // GAP-239/F-1.12: `dailyOperations`, the gate on both reads the history
  // sheet makes (`GET /api/audit-log/…` and `GET /api/business-member`).
  const canViewHistory = selectedRole !== undefined && can(selectedRole, "dailyOperations");
  const [documentTapped, setSelectedDocument] = useState<VehicleDocumentResponse | null>(null);
  const [selectedLeaseDayException, setSelectedLeaseDayException] =
    useState<LeaseDayExceptionResponse | null>(null);
  const vehicleQuery = useQuery({
    queryKey: ["vehicle", vehicleId],
    queryFn: () => api.get<VehicleResponse>(`/api/vehicle/${vehicleId}`),
  });
  const vehicle = vehicleQuery.data;
  const documentsQuery = useQuery({
    queryKey: ["vehicle", vehicleId, "document"],
    queryFn: () => api.get<VehicleDocumentResponse[]>(`/api/vehicle/${vehicleId}/document`),
  });
  const expensesQuery = useQuery({
    queryKey: ["vehicle", vehicleId, "expense"],
    queryFn: () => api.get<ExpenseListRow[]>(`/api/vehicle/${vehicleId}/expense`),
  });
  const leaseHistoryQuery = useQuery({
    queryKey: ["vehicle", vehicleId, "lease"],
    queryFn: () => api.get<VehicleLeaseHistoryRow[]>(`/api/vehicle/${vehicleId}/lease`),
  });
  const dailyLeaseHistoryQuery = useQuery({
    queryKey: dailyLeasesKey(vehicleId),
    queryFn: () => api.get<VehicleDailyLeaseHistoryRow[]>(`/api/vehicle/${vehicleId}/daily-lease`),
  });
  // GAP-293: running until its last day has passed, whether or not one is
  // agreed. The sheets say which one they are for (GAP-323).
  const dailyLeases = dailyLeaseHistoryQuery.data ?? [];
  const currentDailyLeases = unendedDailyLeases(dailyLeases, today);
  const hasDailyLease = currentDailyLeases.length > 0;
  // GAP-264: one agreed with a last day still to come can be ended sooner, and
  // has to be before its vehicle can be archived.
  const canEndDailyLease = currentDailyLeases.some((row) => canBeEnded(row, today));
  // A day can be skipped on one that has not begun, so all of them are read:
  // a skip that was not listed could not be undone (GAP-323).
  const leaseDayExceptionReads = currentDailyLeases.map(({ id }) => ({
    queryKey: skipsKey(id),
    queryFn: () => api.get<LeaseDayExceptionResponse[]>(`/api/daily-lease/${id}/exception`),
  }));
  const leaseDayExceptionQueries = useQueries({ queries: leaseDayExceptionReads });
  const allLeaseDayExceptions = leaseDayExceptionQueries.flatMap(({ data }) => data ?? []);
  const dailyLeaseRead = {
    queryKey: dailyLeasesKey(vehicleId),
    query: dailyLeaseHistoryQuery,
  };
  const dailyLeasesReading = readingOf(queryClient, [dailyLeaseRead]);
  // These only choose the day Skip offers, and the server refuses a day skipped
  // twice: waited for while they are first asked for, not past a failure.
  const skipsReading = readingOf(queryClient, [
    dailyLeaseRead,
    ...leaseDayExceptionQueries.flatMap((query, i) => {
      const read = leaseDayExceptionReads[i];
      return read === undefined || query.isError || query.isPaused || query.failureCount > 0
        ? []
        : [{ queryKey: read.queryKey, query }];
    }),
  ]);
  const incidentsQuery = useQuery({
    queryKey: ["vehicle", vehicleId, "incident"],
    queryFn: () => api.get<IncidentResponse[]>(`/api/vehicle/${vehicleId}/incident`),
  });
  const vehicleState = useQueryState(vehicleQuery);
  const documentsState = useQueryState(documentsQuery);
  const expensesState = useQueryState(expensesQuery);
  const leaseHistoryState = useQueryState(leaseHistoryQuery);
  const dailyLeaseHistoryState = useQueryState(dailyLeaseHistoryQuery);
  const incidentsState = useQueryState(incidentsQuery);

  const documents = documentsQuery.data ?? [];
  const selectedDocument = asItIsNow(documentTapped, documents, "docType");
  const expenses = expensesQuery.data ?? [];
  const incidents = incidentsQuery.data ?? [];
  // A driver change copies the skipped days it carries (GAP-312), so a day can
  // be on two: it is listed once, from the first, whose undo undoes the copy.
  const leaseDayExceptions = allLeaseDayExceptions
    .filter(
      ({ exceptionDate }, i, all) =>
        all.findIndex((other) => other.exceptionDate === exceptionDate) === i,
    )
    .sort((a, b) => (a.exceptionDate < b.exceptionDate ? 1 : -1));
  const historyEntries = buildHistoryEntries(
    leaseHistoryQuery.data ?? [],
    dailyLeases,
    today,
    onSelectLease,
  );
  const historyFailure =
    leaseHistoryState.kind === "error"
      ? leaseHistoryState
      : dailyLeaseHistoryState.kind === "error"
        ? dailyLeaseHistoryState
        : null;

  // F-1.7's entry point, and the one this flow was missing entirely until
  // B10 (GAP-51). Offered when the vehicle is on arrangement B **or has no
  // active arrangement at all** — the latter is precisely the vehicle you
  // would start one on, and `arrangement` is undefined exactly then. Hidden
  // for A and C, whose own start flows live on the calendar (F-2.1/F-5.1);
  // `VehicleCalendarScreen`'s `canStartLease`/`canBookTrip` gate the same way.
  // GAP-264: none of it on an archived vehicle, which takes no new work.
  const takesNewWork = vehicle?.lifecycle === "active";
  const canStartDailyLease =
    takesNewWork && (vehicle.arrangement === undefined || vehicle.arrangement === "B");
  const archiveMutation = useMutation({
    // Which way is decided at the tap, not when it is sent (M-61).
    mutationFn: ({ id, lifecycle }: VehicleResponse) =>
      api.post<VehicleResponse>(
        `/api/vehicle/${id}/${lifecycle === "archived" ? "unarchive" : "archive"}`,
        {},
      ),
    onSuccess: (_saved, { id }) => {
      void queryClient.invalidateQueries({ queryKey: ["vehicle", id] });
      void queryClient.invalidateQueries({ queryKey: ["vehicles"] });
      setArchiveVehicleOpen(false);
    },
  });

  const vehicleActions: ActionSheetAction[] = [
    { key: "calendar", label: "View calendar", icon: CalendarDays, onSelect: onViewCalendar },
    // GAP-239/F-1.12: active vehicles only — the API refuses an archived one
    // (VEHICLE_ARCHIVED), so it is not offered rather than offered and refused.
    ...(canEditDetails && vehicle?.lifecycle === "active"
      ? [
          {
            key: "edit-vehicle",
            label: "Edit details",
            icon: Pencil,
            onSelect: () => setEditVehicleOpen(true),
          },
        ]
      : []),
    // Offered whatever the lifecycle — the trail is most wanted after the fact.
    ...(canViewHistory
      ? [
          {
            key: "vehicle-history",
            label: "Change history",
            icon: History,
            onSelect: () => setHistoryOpen(true),
          },
        ]
      : []),
    {
      key: "paperwork",
      label: "Renew paperwork",
      icon: FileText,
      onSelect: () => {
        setSelectedDocument(null);
        setRenewPaperworkOpen(true);
      },
    },
    ...(canStartDailyLease
      ? [
          {
            key: "daily-lease",
            label: "Start a daily lease",
            icon: CalendarPlus,
            onSelect: onStartDailyLease,
          },
        ]
      : []),
    ...(takesNewWork
      ? [
          {
            key: "book-trip",
            label: "Book trip",
            icon: Route,
            onSelect: onBookTrip,
          },
        ]
      : []),
    // A new driver is a new daily lease (F-4.7), so it goes with the rest.
    ...(takesNewWork && hasDailyLease
      ? [
          {
            key: "change-daily-lease-driver",
            label: "Change daily lease driver",
            icon: UserRound,
            onSelect: () => setChangeDailyLeaseDriverOpen(true),
          },
        ]
      : []),
    ...(hasDailyLease
      ? [
          {
            key: "change-daily-lease-rate",
            label: "Change the daily lease amount",
            icon: PiggyBank,
            onSelect: () => setChangeDailyLeaseRateOpen(true),
          },
          {
            key: "skip-daily-lease-day",
            label: "Skip daily lease day",
            icon: CalendarOff,
            onSelect: () => setSkipDailyLeaseDayOpen(true),
          },
        ]
      : []),
    ...(canEndDailyLease
      ? [
          {
            key: "end-daily-lease",
            label: "End daily lease",
            icon: CalendarOff,
            onSelect: () => setEndDailyLeaseOpen(true),
          },
        ]
      : []),
    {
      key: "change-arrangement",
      label: "Change arrangement",
      icon: RefreshCw,
      onSelect: () => setChangeArrangementOpen(true),
    },
    {
      key: "expense",
      label: "Record expense",
      icon: Receipt,
      onSelect: () => setRecordExpenseOpen(true),
    },
    ...(canRecordLoan
      ? [
          {
            key: "record-loan",
            label: "Record a vehicle loan",
            icon: Landmark,
            onSelect: () => setRecordLoanOpen(true),
          },
        ]
      : []),
    {
      key: "service-interval",
      label: "Service interval",
      icon: Wrench,
      onSelect: () => setServiceIntervalOpen(true),
    },
    {
      key: "incident",
      label: "Report incident",
      icon: TriangleAlert,
      onSelect: () => setReportIncidentOpen(true),
    },
    // GAP-225: this and "Record expense" above were the two actions a
    // repair-cost entry actually needs — F-1.10's own mechanism already
    // existed (built 15 Aug 2026, GAP-26) but was reachable only from the
    // calendar screen, one navigation away from where a repair is normally
    // logged. A peer entry here, matching how "Record off-road days"
    // already sits beside "Record repair cost" on the incident screen.
    {
      key: "mark-unavailable",
      label: "Mark unavailable",
      icon: CalendarOff,
      onSelect: () => setMarkUnavailableOpen(true),
    },
    ...(vehicle?.lifecycle === "active"
      ? [
          {
            key: "archive-vehicle",
            label: "Archive vehicle",
            icon: Archive,
            variant: "destructive" as const,
            groupStart: true,
            onSelect: () => setArchiveVehicleOpen(true),
          },
        ]
      : vehicle?.lifecycle === "archived"
        ? [
            {
              key: "unarchive-vehicle",
              label: "Unarchive vehicle",
              icon: ArchiveRestore,
              groupStart: true,
              onSelect: () => setArchiveVehicleOpen(true),
            },
          ]
        : []),
  ];

  return (
    <Screen
      title={vehicle?.registration ?? "Vehicle"}
      onBack={onBack}
      action={{ label: "Vehicle actions", icon: MoreVertical, onClick: () => setActionsOpen(true) }}
    >
      {vehicleState.kind === "error" ? (
        <QueryStateFailure
          error={vehicleState.error}
          retry={vehicleState.retry}
          of="this vehicle"
        />
      ) : vehicle === undefined ? (
        <p className="text-body-sm text-ink-muted">Loading this vehicle…</p>
      ) : (
        <div className="flex flex-col gap-4">
          <Card className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <EntityAvatar kind="vehicle" vehicleType={vehicle.vehicleType} size="detail" />
              <div>
                <p className="text-label text-ink-secondary">Registration</p>
                <p className="text-title text-ink-primary">{vehicle.registration}</p>
              </div>
            </div>
            <div>
              <p className="text-label text-ink-secondary">Type</p>
              <p className="text-body text-ink-primary">{vehicle.vehicleType}</p>
            </div>
            <div>
              <p className="text-label text-ink-secondary">Status</p>
              <Badge variant={VEHICLE_LIFECYCLE_VARIANT[vehicle.lifecycle]}>
                {VEHICLE_LIFECYCLE_LABEL[vehicle.lifecycle]}
              </Badge>
            </div>
            <div>
              <p className="text-label text-ink-secondary">Arrangement</p>
              {vehicle.arrangement !== undefined ? (
                <Badge variant={ARRANGEMENT_BADGE_VARIANT[vehicle.arrangement]}>
                  {ARRANGEMENT_LABEL[vehicle.arrangement] ?? vehicle.arrangement}
                </Badge>
              ) : (
                <NotAvailable reason="no active arrangement" />
              )}
            </div>
          </Card>

          {/* F-3.5/UC-13/GAP-68: informational only — never blocks or pre-fills
              Record expense, per that flow's own Accept clause. Absent
              entirely unless `maintenance.due`, itself only ever true when an
              interval is set (CLAUDE.md → Numbers that go wrong quietly: no
              interval, no guessed prompt). */}
          {vehicle.maintenance?.due === true ? (
            <AlertStrip severity="warning" icon={Wrench}>
              Due for servicing
              {vehicle.maintenance.kmSinceLastServiceKm !== null
                ? ` — ${vehicle.maintenance.kmSinceLastServiceKm.toLocaleString("en-LK")} km since the last one`
                : ""}
            </AlertStrip>
          ) : null}

          {documentsState.kind === "error" ? (
            <QueryStateFailure
              error={documentsState.error}
              retry={documentsState.retry}
              of="paperwork"
            />
          ) : null}
          {documents.length > 0 ? (
            <Section
              title="Paperwork"
              count={documents.length}
              items={documents.map((doc) => (
                <button
                  key={doc.docType}
                  type="button"
                  onClick={() => {
                    setSelectedDocument(doc);
                    setRenewPaperworkOpen(true);
                  }}
                  className="w-full text-left"
                >
                  <Card className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-body text-ink-primary">
                        {VEHICLE_DOC_TYPE_LABEL[doc.docType] ?? doc.docType}
                      </p>
                      {doc.reference !== undefined ? (
                        <p className="text-caption text-ink-muted">{doc.reference}</p>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2">
                      <p className="text-body-sm text-ink-muted">
                        Expires {formatShortDate(doc.expiryDate)}
                      </p>
                      <ChevronRight className="size-4 text-ink-muted" aria-hidden />
                    </div>
                  </Card>
                </button>
              ))}
            />
          ) : null}

          {/* F-12.4/UI §7.12 (GAP-238): `viewReports`, the read's own gate
              (W-70 — the manager pays it, so he sees what is left). */}
          <Can cap="viewReports">
            <VehicleLoanSection vehicleId={vehicleId} today={today} />
          </Can>

          {expensesState.kind === "error" ? (
            <QueryStateFailure
              error={expensesState.error}
              retry={expensesState.retry}
              of="this vehicle's costs"
            />
          ) : null}
          <ExpenseCostSection
            title="Costs"
            expenses={expenses}
            formatDate={formatShortDate}
            invalidateKeys={[["vehicle", vehicleId, "expense"]]}
            today={today}
          />

          {incidentsState.kind === "error" ? (
            <QueryStateFailure
              error={incidentsState.error}
              retry={incidentsState.retry}
              of="incidents"
            />
          ) : null}
          {incidents.length > 0 ? (
            <Section
              title="Incidents"
              count={incidents.length}
              items={incidents.map((incident) => (
                <button
                  key={incident.id}
                  type="button"
                  onClick={() => onSelectIncident(incident.id)}
                  className="w-full text-left"
                >
                  <Card
                    accent={INCIDENT_STATUS_BADGE_VARIANT[incident.status]}
                    className="flex items-center justify-between gap-4"
                  >
                    <div>
                      <p className="text-body text-ink-primary">
                        {incident.description ?? "Incident with no description"}
                      </p>
                      <p className="text-caption text-ink-muted">
                        {formatShortDate(incident.occurredOn)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={INCIDENT_STATUS_BADGE_VARIANT[incident.status]}>
                        {INCIDENT_STATUS_LABEL[incident.status] ?? incident.status}
                      </Badge>
                      <ChevronRight className="size-4 text-ink-muted" aria-hidden />
                    </div>
                  </Card>
                </button>
              ))}
            />
          ) : null}

          {historyFailure !== null ? (
            <QueryStateFailure
              error={historyFailure.error}
              retry={() => {
                if (leaseHistoryState.kind === "error") leaseHistoryState.retry();
                if (dailyLeaseHistoryState.kind === "error") dailyLeaseHistoryState.retry();
              }}
              of="this vehicle's history"
            />
          ) : null}
          {historyEntries.length > 0 ? (
            <section className="flex flex-col gap-2">
              <h2 className="text-label font-medium text-ink-secondary">
                History · {historyEntries.length}
              </h2>
              <Card>
                <Timeline entries={historyEntries} />
              </Card>
            </section>
          ) : null}

          {leaseDayExceptionQueries.map((query, i) => {
            const row = currentDailyLeases[i];
            const state = stateOfQuery(query);
            return state.kind === "error" && row !== undefined ? (
              <QueryStateFailure
                key={row.id}
                error={state.error}
                retry={state.retry}
                of={`the skipped days of ${row.driverName}'s daily lease from ${formatShortDate(row.effectiveFrom)}`}
              />
            ) : null;
          })}
          {leaseDayExceptions.length > 0 ? (
            <Section
              title="Skipped daily-lease days"
              count={leaseDayExceptions.length}
              items={leaseDayExceptions.map((exception) => (
                <Card key={exception.id} className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-body text-ink-primary">
                      {formatShortDate(exception.exceptionDate)}
                    </p>
                    {exception.reason !== null ? (
                      <p className="text-caption text-ink-muted">{exception.reason}</p>
                    ) : null}
                  </div>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setSelectedLeaseDayException(exception);
                      setVoidLeaseDayExceptionOpen(true);
                    }}
                  >
                    Undo skip
                  </Button>
                </Card>
              ))}
            />
          ) : null}

          <ReportIncidentSheet
            open={reportIncidentOpen}
            onOpenChange={setReportIncidentOpen}
            vehicleId={vehicleId}
            today={today}
            onCreated={(incidentId) => {
              setReportIncidentOpen(false);
              onSelectIncident(incidentId);
            }}
          />
          <RecordExpenseSheet
            open={recordExpenseOpen}
            onOpenChange={setRecordExpenseOpen}
            vehicleId={vehicleId}
            today={today}
            onRecorded={() => setRecordExpenseOpen(false)}
          />
          <RenewVehicleDocumentSheet
            open={renewPaperworkOpen}
            onOpenChange={setRenewPaperworkOpen}
            vehicleId={vehicleId}
            today={today}
            {...(selectedDocument !== null ? { initialDocument: selectedDocument } : {})}
          />
          <ChangeVehicleArrangementSheet
            open={changeArrangementOpen}
            onOpenChange={setChangeArrangementOpen}
            vehicleId={vehicleId}
            currentArrangement={vehicle.arrangement}
            today={today}
          />
          <ChangeDailyLeaseDriverSheet
            open={changeDailyLeaseDriverOpen}
            onOpenChange={setChangeDailyLeaseDriverOpen}
            vehicleId={vehicleId}
            dailyLeases={dailyLeases}
            reading={dailyLeasesReading}
            today={today}
          />
          <EndDailyLeaseSheet
            open={endDailyLeaseOpen}
            onOpenChange={setEndDailyLeaseOpen}
            vehicleId={vehicleId}
            dailyLeases={dailyLeases}
            reading={dailyLeasesReading}
            today={today}
          />
          <SkipDailyLeaseDaySheet
            open={skipDailyLeaseDayOpen}
            onOpenChange={setSkipDailyLeaseDayOpen}
            vehicleId={vehicleId}
            dailyLeases={dailyLeases}
            skips={allLeaseDayExceptions}
            reading={skipsReading}
            today={today}
          />
          <VoidLeaseDayExceptionSheet
            open={voidLeaseDayExceptionOpen}
            onOpenChange={(open) => {
              setVoidLeaseDayExceptionOpen(open);
              if (!open) setSelectedLeaseDayException(null);
            }}
            vehicleId={vehicleId}
            dailyLeaseId={selectedLeaseDayException?.dailyLeaseId ?? null}
            exception={selectedLeaseDayException}
          />
          <ChangeDailyLeaseRateSheet
            open={changeDailyLeaseRateOpen}
            onOpenChange={setChangeDailyLeaseRateOpen}
            vehicleId={vehicleId}
            dailyLeases={dailyLeases}
            reading={dailyLeasesReading}
            today={today}
          />
          <EditVehicleSheet
            open={editVehicleOpen}
            onOpenChange={setEditVehicleOpen}
            vehicle={vehicle}
          />
          <EntityHistorySheet
            open={historyOpen}
            onOpenChange={setHistoryOpen}
            table="vehicle"
            recordId={vehicleId}
            of="this vehicle"
          />
          <SetServiceIntervalSheet
            open={serviceIntervalOpen}
            onOpenChange={setServiceIntervalOpen}
            vehicleId={vehicleId}
            currentServiceIntervalKm={vehicle.serviceIntervalKm}
          />
          {canRecordLoan ? (
            <RecordVehicleLoanSheet
              open={recordLoanOpen}
              onOpenChange={setRecordLoanOpen}
              vehicleId={vehicleId}
              today={today}
            />
          ) : null}
          <MarkVehicleUnavailableSheet
            open={markUnavailableOpen}
            onOpenChange={setMarkUnavailableOpen}
            vehicleId={vehicleId}
            today={today}
          />
          <Sheet
            open={archiveVehicleOpen}
            onOpenChange={setArchiveVehicleOpen}
            title={vehicle.lifecycle === "archived" ? "Unarchive vehicle?" : "Archive vehicle?"}
          >
            <div className="flex flex-col gap-4 pb-2">
              <p className="text-body text-ink-secondary">
                {vehicle.lifecycle === "archived"
                  ? "This puts the vehicle back into active lists and pickers. Its history is unchanged."
                  : "No new rental, daily lease or trip can start on this vehicle. Costs and incidents up to today can still be added, and every past record and report stays."}
              </p>
              {archiveMutation.isError ? (
                <p className="text-body-sm text-critical-ink">{archiveMutation.error.message}</p>
              ) : null}
              <DialogConfirmFooter
                confirmLabel={
                  vehicle.lifecycle === "archived" ? "Unarchive vehicle" : "Archive vehicle"
                }
                variant={vehicle.lifecycle === "archived" ? "primary" : "destructive"}
                onConfirm={() => archiveMutation.mutate(vehicle)}
                onCancel={() => setArchiveVehicleOpen(false)}
              />
            </div>
          </Sheet>
          <ActionSheet
            open={actionsOpen}
            onOpenChange={setActionsOpen}
            title="Vehicle actions"
            actions={vehicleActions}
          />
        </div>
      )}
    </Screen>
  );
}

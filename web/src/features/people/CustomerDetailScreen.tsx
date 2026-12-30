import { parse, type Minor } from "@fleetsettle/shared";
import type {
  CustomerResponse,
  LeaseObligationRow,
  ListCustomerDepositsResponse,
  ListPaymentsResponse,
  ListWriteOffsResponse,
  SessionResponse,
  WriteOffListRow,
} from "@fleetsettle/shared/schemas";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, FileX2, History, MoreVertical, Pencil } from "lucide-react";
import { useEffect, useState } from "react";
import { Money } from "../../components/Money.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { ActionSheet, type ActionSheetAction } from "../../design/primitives/ActionSheet.js";
import { Badge } from "../../design/primitives/Badge.js";
import { Button } from "../../design/primitives/Button.js";
import { Card } from "../../design/primitives/Card.js";
import { EntityAvatar } from "../../design/primitives/EntityAvatar.js";
import { NoteField } from "../../design/primitives/NoteField.js";
import { Screen } from "../../design/primitives/Screen.js";
import { Section } from "../../design/primitives/Section.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import {
  AGEING_BUCKET_LABEL,
  AGEING_BUCKET_VARIANT,
  computeAgeingBucket,
} from "../../lib/ageingBucket.js";
import { useApi } from "../../lib/ApiContext.js";
import { can } from "../../lib/capabilities.js";
import { OBLIGATION_KIND_LABEL, OBLIGATION_STATUS_LABEL } from "../../lib/obligationStatusLabel.js";
import { PAYMENT_STATUS_LABEL } from "../../lib/paymentStatusLabel.js";
import { resolveSelectedMembership } from "../../lib/selectedMembership.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { CollectPaymentSheet } from "../leases/CollectPaymentSheet.js";
import { CustomerDepositsSection } from "./CustomerDepositsSection.js";
import { EditCustomerSheet } from "./EditCustomerSheet.js";
import { EntityHistorySheet } from "../history/EntityHistorySheet.js";
import { VoidObligationSheet } from "./VoidObligationSheet.js";
import { VoidWriteOffSheet } from "./VoidWriteOffSheet.js";
import { WriteOffBalanceSheet } from "./WriteOffBalanceSheet.js";
import { WriteOffRecoveriesSheet } from "./WriteOffRecoveriesSheet.js";
import { WriteOffRecoverySheet } from "./WriteOffRecoverySheet.js";
import { useBusinessToday, useDateAtOpening } from "../../lib/useBusinessToday.js";

export interface CustomerDetailScreenProps {
  customerId: string;
  onBack: () => void;
}

function formatShortDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

/** GAP-203/H-1/D2: see `LeaseHubScreen`'s own copy — a partial write-off is gone from outstanding just as a waiver is, and this figure feeds the customer's total. */
function outstandingMinor(due: LeaseObligationRow): Minor {
  return (BigInt(due.amountMinor) -
    BigInt(due.settledMinor) -
    BigInt(due.waivedMinor) -
    BigInt(due.writtenOffMinor)) as Minor;
}

function totalOutstandingMinor(dues: LeaseObligationRow[]): Minor {
  return dues.reduce<Minor>((total, due) => (total + outstandingMinor(due)) as Minor, 0n as Minor);
}

function detailRows(customer: CustomerResponse): Array<{ label: string; value: string }> {
  return [
    {
      label: "Type",
      value: customer.customerType === "person" ? "Person" : "Organisation",
    },
    ...(customer.mobile !== null ? [{ label: "Mobile", value: customer.mobile }] : []),
    ...(customer.nic !== null ? [{ label: "NIC", value: customer.nic }] : []),
    ...(customer.registrationNo !== null
      ? [{ label: "Registration", value: customer.registrationNo }]
      : []),
    ...(customer.contactPerson !== null
      ? [{ label: "Contact person", value: customer.contactPerson }]
      : []),
    ...(customer.address !== null ? [{ label: "Address", value: customer.address }] : []),
  ];
}

/**
 * A4/GAP-22: the API already exposes the customer detail, outstanding dues
 * and payment history, but `/people/customers/:customerId` was still routed
 * to `NotBuiltYetScreen`. This screen makes that route useful without adding
 * new API dependency: it reads the existing rows and reuses
 * `CollectPaymentSheet`, whose server write is still party-level and whose
 * preview stays oldest-first.
 */
export function CustomerDetailScreen({ customerId, onBack }: CustomerDetailScreenProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const today = useBusinessToday();
  const [collectOpen, setCollectOpen] = useState(false);
  const collectDate = useDateAtOpening(collectOpen, today);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveReason, setArchiveReason] = useState("");
  const [writeOffOpen, setWriteOffOpen] = useState(false);
  const [recoveryTarget, setRecoveryTarget] = useState<WriteOffListRow | null>(null);
  const [voidWriteOffTarget, setVoidWriteOffTarget] = useState<WriteOffListRow | null>(null);
  const [voidObligationTarget, setVoidObligationTarget] = useState<string | null>(null);
  const [recoveriesTarget, setRecoveriesTarget] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const customerQuery = useQuery({
    queryKey: ["customer", customerId],
    queryFn: () => api.get<CustomerResponse>(`/api/customer/${customerId}`),
  });
  const duesQuery = useQuery({
    queryKey: ["customer", customerId, "obligation"],
    queryFn: () => api.get<LeaseObligationRow[]>(`/api/customer/${customerId}/obligation`),
  });
  const paymentsQuery = useQuery({
    queryKey: ["customer", customerId, "payment"],
    queryFn: () => api.get<ListPaymentsResponse>(`/api/customer/${customerId}/payment`),
  });
  const session = queryClient.getQueryData<SessionResponse>(["session"]);
  const selectedRole = session !== undefined ? resolveSelectedMembership(session)?.role : undefined;
  // GAP-155: `listWriteOffsHandler` is `dailyOperations` — the same gate as
  // recording the recovery it exists to serve for a manager — so this reuses
  // `canRecordRecovery` rather than a second identical check. Creating and
  // voiding a write-off stay `writeOffOrWaiveAboveThreshold` (`canWriteOff`,
  // below): only who can *see* widened, not who can create or reverse one.
  const canRecordRecovery = selectedRole !== undefined && can(selectedRole, "dailyOperations");
  const canWriteOff =
    selectedRole !== undefined && can(selectedRole, "writeOffOrWaiveAboveThreshold");
  // GAP-147: `voidObligationHandler` is also `dailyOperations`, the same
  // capability as `canRecordRecovery` above — kept as its own name since
  // the two gate unrelated actions that only coincidentally share a
  // capability today (the anti-pattern the original review flagged in
  // `canVoidWriteOff`/`canWriteOff` — two names for one check is fine only
  // when they mean the same thing).
  const canVoidObligation = selectedRole !== undefined && can(selectedRole, "dailyOperations");
  // GAP-239: the same `manageEntities` gate `PATCH /api/customer/{id}` checks.
  const canEditDetails = selectedRole !== undefined && can(selectedRole, "manageEntities");
  // GAP-239/F-1.12: `dailyOperations`, the gate on both reads the history
  // sheet makes (`GET /api/audit-log/…` and `GET /api/business-member`).
  const canViewHistory = selectedRole !== undefined && can(selectedRole, "dailyOperations");
  const writeOffsQuery = useQuery({
    queryKey: ["write-off", "customer", customerId],
    queryFn: () =>
      api.get<ListWriteOffsResponse>(
        `/api/write-off?partyType=customer&partyCustomerId=${encodeURIComponent(customerId)}`,
      ),
    enabled: canRecordRecovery,
  });

  // GAP-231: a customer's deposits (one per lease that took one) and their
  // movements, so one recorded by mistake at closure or release can be
  // voided here — `listCustomerDepositsHandler` and the void are both
  // `dailyOperations`, the same gate as `canVoidObligation`.
  const canVoidDepositMovement = selectedRole !== undefined && can(selectedRole, "dailyOperations");
  const depositsQuery = useQuery({
    queryKey: ["customer", customerId, "deposit"],
    queryFn: () => api.get<ListCustomerDepositsResponse>(`/api/customer/${customerId}/deposit`),
    enabled: canVoidDepositMovement,
  });

  const customerState = useQueryState(customerQuery);
  const depositsState = useQueryState(depositsQuery);
  const duesState = useQueryState(duesQuery);
  const paymentsState = useQueryState(paymentsQuery);
  const writeOffsState = useQueryState(writeOffsQuery);
  const customer = customerQuery.data;
  const dues = duesQuery.data ?? [];
  const payments = paymentsQuery.data ?? [];
  const writeOffs = writeOffsQuery.data ?? [];

  useEffect(() => {
    if (archiveOpen) setArchiveReason("");
  }, [archiveOpen]);

  const archiveMutation = useMutation({
    mutationFn: () => {
      if (customer === undefined) throw new Error("Choose a customer");
      if (customer.archivedAt !== null && customer.archivedAt !== undefined) {
        return api.post<CustomerResponse>(`/api/customer/${customerId}/unarchive`, {});
      }
      return api.post<CustomerResponse>(`/api/customer/${customerId}/archive`, {
        reason: archiveReason.trim(),
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["customer", customerId] });
      void queryClient.invalidateQueries({ queryKey: ["customers"] });
      setArchiveOpen(false);
    },
  });

  // Offered archived or not — the trail is most wanted after the fact.
  const historyActions: ActionSheetAction[] = canViewHistory
    ? [
        {
          key: "customer-history",
          label: "Change history",
          icon: History,
          onSelect: () => setHistoryOpen(true),
        },
      ]
    : [];
  const customerActions: ActionSheetAction[] =
    customer?.archivedAt !== null && customer?.archivedAt !== undefined
      ? [
          ...historyActions,
          {
            key: "unarchive-customer",
            label: "Unarchive customer",
            icon: ArchiveRestore,
            onSelect: () => setArchiveOpen(true),
          },
        ]
      : [
          // GAP-239/F-1.12: not offered once archived — the API refuses
          // (PARTY_ARCHIVED); unarchive first.
          ...(canEditDetails
            ? [
                {
                  key: "edit-customer",
                  label: "Edit details",
                  icon: Pencil,
                  onSelect: () => setEditOpen(true),
                },
              ]
            : []),
          ...historyActions,
          ...(canWriteOff
            ? [
                {
                  key: "write-off-customer",
                  label: "Write off balance",
                  icon: FileX2,
                  onSelect: () => setWriteOffOpen(true),
                },
              ]
            : []),
          {
            key: "archive-customer",
            label: "Archive customer",
            icon: Archive,
            onSelect: () => setArchiveOpen(true),
          },
        ];

  return (
    <Screen
      title={customer?.name ?? "Customer"}
      onBack={onBack}
      {...(customer !== undefined
        ? {
            action: {
              label: "Customer actions",
              icon: MoreVertical,
              onClick: () => setActionsOpen(true),
            },
          }
        : {})}
      {...(customer !== undefined && duesQuery.data !== undefined
        ? {
            primaryAction: {
              label: "Collect payment",
              onClick: () => setCollectOpen(true),
            },
          }
        : {})}
    >
      {customerState.kind === "error" ? (
        <QueryStateFailure
          error={customerState.error}
          retry={customerState.retry}
          of="this customer"
        />
      ) : customer === undefined ? (
        <p className="text-body-sm text-ink-muted">Loading…</p>
      ) : (
        <div className="flex flex-col gap-5">
          <Card className="flex flex-col gap-3">
            {/* Screen's own title already shows the name (§6.1's h1) — the
                avatar here is a visual identity marker, not a second copy
                of the text. */}
            <EntityAvatar
              kind="customer"
              customerType={customer.customerType}
              name={customer.name}
              size="detail"
            />
            <div>
              <p className="text-label text-ink-secondary">Status</p>
              <Badge
                variant={
                  customer.archivedAt !== null && customer.archivedAt !== undefined
                    ? "warning"
                    : "good"
                }
              >
                {customer.archivedAt !== null && customer.archivedAt !== undefined
                  ? "Archived"
                  : "Active"}
              </Badge>
            </div>
            {detailRows(customer).map((row) => (
              <div key={row.label}>
                <p className="text-label text-ink-secondary">{row.label}</p>
                <p className="text-body text-ink-primary">{row.value}</p>
              </div>
            ))}
          </Card>

          {duesState.kind === "error" ? (
            <QueryStateFailure
              error={duesState.error}
              retry={duesState.retry}
              of="this customer's dues"
            />
          ) : duesQuery.data === undefined ? (
            <p className="text-body-sm text-ink-muted">Loading dues…</p>
          ) : dues.length === 0 ? (
            <Card>
              <p className="text-body text-ink-secondary">No outstanding dues.</p>
            </Card>
          ) : (
            <Section
              title="Outstanding dues"
              count={dues.length}
              total={<Money value={totalOutstandingMinor(dues)} />}
              items={dues.map((due) => {
                const bucket = computeAgeingBucket(due.effectiveDueOn, today);
                return (
                  <Card
                    key={due.id}
                    className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <p className="text-body text-ink-primary">
                        {OBLIGATION_KIND_LABEL[due.kind] ?? due.kind}
                      </p>
                      <p className="text-caption text-ink-muted">
                        {formatShortDate(due.dueOn)} ·{" "}
                        {OBLIGATION_STATUS_LABEL[due.status] ?? due.status}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-4">
                      <div className="flex flex-col items-end gap-1">
                        <Money value={outstandingMinor(due)} />
                        {/* §7.11: "dues as work queues with due-age chips" */}
                        <Badge variant={AGEING_BUCKET_VARIANT[bucket]}>
                          {AGEING_BUCKET_LABEL[bucket]}
                        </Badge>
                      </div>
                      {/* GAP-147/INV-36 §3.10: post_closure_charge is the
                          only obligation kind raised directly, so it is the
                          only one voidable directly — every other kind
                          corrects at its own source (close the lease, void
                          the day, cancel the trip). */}
                      {canVoidObligation && due.kind === "post_closure_charge" ? (
                        <button
                          type="button"
                          onClick={() => setVoidObligationTarget(due.id)}
                          className="min-h-tap rounded-sm border border-critical px-3 text-body text-critical-ink"
                        >
                          Void charge
                        </button>
                      ) : null}
                    </div>
                  </Card>
                );
              })}
            />
          )}

          {paymentsState.kind === "error" ? (
            <QueryStateFailure
              error={paymentsState.error}
              retry={paymentsState.retry}
              of="this customer's payments"
            />
          ) : paymentsQuery.data === undefined ? (
            <p className="text-body-sm text-ink-muted">Loading payments…</p>
          ) : payments.length === 0 ? (
            <Card>
              <p className="text-body text-ink-secondary">No payments recorded.</p>
            </Card>
          ) : (
            <Section
              title="Payments"
              count={payments.length}
              items={payments.map((payment) => (
                <Card key={payment.id} className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-body text-ink-primary">
                      {payment.direction === "received" ? "Received" : "Paid"}
                    </p>
                    <p className="text-caption text-ink-muted">
                      {formatShortDate(payment.occurredOn)} · {PAYMENT_STATUS_LABEL[payment.status]}
                    </p>
                  </div>
                  <Money value={parse(payment.amountMinor)} />
                </Card>
              ))}
            />
          )}

          {!canVoidDepositMovement ? null : depositsState.kind === "error" ? (
            <QueryStateFailure
              error={depositsState.error}
              retry={depositsState.retry}
              of="this customer's deposits"
            />
          ) : depositsQuery.data === undefined ? (
            <p className="text-body-sm text-ink-muted">Loading deposits…</p>
          ) : (
            <CustomerDepositsSection
              customerId={customerId}
              deposits={depositsQuery.data}
              archived={customer.archivedAt !== null && customer.archivedAt !== undefined}
              today={today}
            />
          )}

          {canRecordRecovery && writeOffsState.kind === "error" ? (
            <QueryStateFailure
              error={writeOffsState.error}
              retry={writeOffsState.retry}
              of="this customer's write-offs"
            />
          ) : canRecordRecovery && writeOffs.length > 0 ? (
            <Section
              title="Written off losses"
              count={writeOffs.length}
              items={writeOffs.map((writeOff) => (
                <Card
                  key={writeOff.id}
                  className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="text-body text-ink-primary">{writeOff.reason}</p>
                    <p className="text-caption text-ink-muted">
                      {formatShortDate(writeOff.writtenOffOn)}
                      {writeOff.voidedAt !== null ? " · voided" : ""}
                    </p>
                  </div>
                  <div className="flex flex-col gap-4 sm:items-end">
                    <Money value={parse(writeOff.amountMinor)} />
                    {canRecordRecovery && writeOff.voidedAt === null ? (
                      <button
                        type="button"
                        onClick={() => setRecoveryTarget(writeOff)}
                        className="min-h-tap rounded-sm border border-transparent bg-surface-sunken px-3 text-body text-ink-primary"
                      >
                        Record recovery
                      </button>
                    ) : null}
                    {canRecordRecovery ? (
                      <button
                        type="button"
                        onClick={() => setRecoveriesTarget(writeOff.id)}
                        className="min-h-tap rounded-sm border border-transparent bg-surface-sunken px-3 text-body text-ink-primary"
                      >
                        View recoveries
                      </button>
                    ) : null}
                    {canWriteOff && writeOff.voidedAt === null ? (
                      <button
                        type="button"
                        onClick={() => setVoidWriteOffTarget(writeOff)}
                        className="min-h-tap rounded-sm border border-critical px-3 text-body text-critical-ink"
                      >
                        Void write-off
                      </button>
                    ) : null}
                  </div>
                </Card>
              ))}
            />
          ) : null}

          <CollectPaymentSheet
            open={collectOpen}
            onOpenChange={setCollectOpen}
            customerId={customerId}
            customerName={customer.name}
            dues={dues}
            today={collectDate}
            onCollected={() => {
              void queryClient.invalidateQueries({
                queryKey: ["customer", customerId, "obligation"],
              });
              void queryClient.invalidateQueries({ queryKey: ["customer", customerId, "payment"] });
              void queryClient.invalidateQueries({ queryKey: ["payment"] });
              void queryClient.invalidateQueries({ queryKey: ["home"] });
              // GAP-144 (19 Aug 2026 live QA pass, F-7): same gap as
              // QuickPaymentSheet's own fix — Home's "Rent due" list reads
              // `["reports", "receivables"]`, which `["home"]` never reaches.
              void queryClient.invalidateQueries({ queryKey: ["reports"] });
            }}
          />
          <WriteOffBalanceSheet
            open={writeOffOpen}
            onOpenChange={setWriteOffOpen}
            party={{ type: "customer", id: customerId }}
            today={today}
          />
          {recoveryTarget !== null ? (
            <WriteOffRecoverySheet
              open={recoveryTarget !== null}
              onOpenChange={(open) => {
                if (!open) setRecoveryTarget(null);
              }}
              writeOffId={recoveryTarget.id}
              party={{ type: "customer", id: customerId }}
              today={today}
            />
          ) : null}
          {voidWriteOffTarget !== null ? (
            <VoidWriteOffSheet
              open={voidWriteOffTarget !== null}
              onOpenChange={(open) => {
                if (!open) setVoidWriteOffTarget(null);
              }}
              writeOffId={voidWriteOffTarget.id}
              party={{ type: "customer", id: customerId }}
            />
          ) : null}
          <VoidObligationSheet
            open={voidObligationTarget !== null}
            onOpenChange={(open) => {
              if (!open) setVoidObligationTarget(null);
            }}
            customerId={customerId}
            obligationId={voidObligationTarget}
          />
          {recoveriesTarget !== null ? (
            <WriteOffRecoveriesSheet
              open={recoveriesTarget !== null}
              onOpenChange={(open) => {
                if (!open) setRecoveriesTarget(null);
              }}
              writeOffId={recoveriesTarget}
              party={{ type: "customer", id: customerId }}
            />
          ) : null}
          <EditCustomerSheet open={editOpen} onOpenChange={setEditOpen} customer={customer} />
          <EntityHistorySheet
            open={historyOpen}
            onOpenChange={setHistoryOpen}
            table="customer"
            recordId={customerId}
            of="this customer"
          />
          <ActionSheet
            open={actionsOpen}
            onOpenChange={setActionsOpen}
            title="Customer actions"
            actions={customerActions}
          />
          <Sheet
            open={archiveOpen}
            onOpenChange={setArchiveOpen}
            title={
              customer.archivedAt !== null && customer.archivedAt !== undefined
                ? "Unarchive customer?"
                : "Archive customer?"
            }
          >
            <div className="flex flex-col gap-4 pb-2">
              <p className="text-body text-ink-secondary">
                {customer.archivedAt !== null && customer.archivedAt !== undefined
                  ? "This puts the customer back into pickers. Existing history is unchanged."
                  : "This hides the customer from new work. The API refuses this while money is still open."}
              </p>
              {customer.archivedAt === null || customer.archivedAt === undefined ? (
                <NoteField label="Reason" value={archiveReason} onChange={setArchiveReason} />
              ) : null}
              {archiveMutation.isError ? (
                <p className="text-body-sm text-critical-ink">{archiveMutation.error.message}</p>
              ) : null}
              <Button
                size="cta"
                variant={
                  customer.archivedAt !== null && customer.archivedAt !== undefined
                    ? "primary"
                    : "destructive"
                }
                disabled={
                  archiveMutation.isPending ||
                  ((customer.archivedAt === null || customer.archivedAt === undefined) &&
                    archiveReason.trim() === "")
                }
                onClick={() => archiveMutation.mutate()}
              >
                {customer.archivedAt !== null && customer.archivedAt !== undefined
                  ? "Unarchive customer"
                  : "Archive customer"}
              </Button>
            </div>
          </Sheet>
        </div>
      )}
    </Screen>
  );
}

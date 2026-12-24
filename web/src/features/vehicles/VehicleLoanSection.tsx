import type { BusinessDate } from "@fleetsettle/shared";
import { parse } from "@fleetsettle/shared";
import type {
  BusinessMemberResponse,
  LoanPaymentResponse,
  SessionResponse,
  VehicleLoanResponse,
} from "@fleetsettle/shared/schemas";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { Money } from "../../components/Money.js";
import { NotAvailable } from "../../components/NotAvailable.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { Badge } from "../../design/primitives/Badge.js";
import { Button } from "../../design/primitives/Button.js";
import { Card } from "../../design/primitives/Card.js";
import { Section } from "../../design/primitives/Section.js";
import { useApi } from "../../lib/ApiContext.js";
import { can } from "../../lib/capabilities.js";
import { formatShortDate } from "../../lib/formatShortDate.js";
import { resolveSelectedMembership } from "../../lib/selectedMembership.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { loanPaymentsKey, vehicleLoansKey } from "./loanQueries.js";
import { RecordLoanPaymentSheet } from "./RecordLoanPaymentSheet.js";
import { SettleVehicleLoanSheet } from "./SettleVehicleLoanSheet.js";
import { VoidLoanPaymentSheet } from "./VoidLoanPaymentSheet.js";

export interface VehicleLoanSectionProps {
  vehicleId: string;
  today: BusinessDate;
}

/** F-12.4/§3.3: "Behind by Rs X", "up to date", or not available — never a fabricated zero (W-56), never colour alone. */
function BehindBy({ loan }: { loan: VehicleLoanResponse }) {
  if (loan.behindByMinor === null) {
    return (
      <p className="text-body-sm text-ink-secondary">
        Behind by <NotAvailable reason="no monthly instalment entered" />
      </p>
    );
  }
  const behindBy = parse(loan.behindByMinor);
  if (behindBy === 0n) {
    return (
      <p className="flex items-center gap-1 text-body-sm text-good-ink">
        <CircleCheck className="size-4" aria-hidden />
        <span>
          Behind by <Money value={behindBy} /> · up to date
        </span>
      </p>
    );
  }
  return (
    <p className="flex items-center gap-1 text-body-sm text-warning-ink">
      <TriangleAlert className="size-4" aria-hidden />
      <span>
        Behind by <Money value={behindBy} />
      </span>
    </p>
  );
}

function PaymentRow({
  payment,
  canVoid,
  onVoid,
}: {
  payment: LoanPaymentResponse;
  canVoid: boolean;
  onVoid: () => void;
}) {
  const voided = payment.voidedAt !== null;
  const waived = parse(payment.waivedMinor);
  return (
    <div className="flex items-center justify-between gap-4 border-t border-line-hairline pt-2">
      <div className="min-w-0">
        {/* Only the figure and date are struck through — the reason stays readable. */}
        <div className={voided ? "line-through" : undefined}>
          <p className="text-body text-ink-primary">
            <Money value={parse(payment.amountMinor)} />
          </p>
          <p className="text-caption text-ink-muted">
            {formatShortDate(payment.paidOn)}
            {payment.isSettlement
              ? isPaidInFullClose(payment)
                ? " · Closed, paid in full"
                : " · Settled and closed"
              : ""}
          </p>
          {payment.isSettlement && waived > 0n ? (
            <p className="text-caption text-ink-muted">
              Waived by the lender <Money value={waived} />
            </p>
          ) : null}
        </div>
        {voided ? (
          <p className="text-caption break-words text-ink-muted">
            Voided{payment.voidedReason !== null ? ` — ${payment.voidedReason}` : ""}
          </p>
        ) : null}
      </div>
      {canVoid && !voided ? (
        <Button variant="ghost" onClick={onVoid}>
          Void
        </Button>
      ) : null}
    </div>
  );
}

/**
 * A closing payment of Rs 0 with nothing waived is not a settlement at all:
 * the instalments had already paid the loan off, and closing it only
 * recorded the date (GAP-238 review 2).
 */
function isPaidInFullClose(payment: LoanPaymentResponse): boolean {
  return (
    payment.isSettlement && parse(payment.amountMinor) === 0n && parse(payment.waivedMinor) === 0n
  );
}

/** What is true of a closed loan: when it closed, what was paid to close it, and what the lender let go. */
function ClosedSummary({
  loan,
  closing,
}: {
  loan: VehicleLoanResponse;
  closing: LoanPaymentResponse | undefined;
}) {
  const waived = closing !== undefined ? parse(closing.waivedMinor) : null;
  const paidInFull = closing !== undefined && isPaidInFullClose(closing);
  return (
    <div className="flex flex-col gap-1">
      <p className="flex items-center gap-1 text-body-sm text-good-ink">
        <CircleCheck className="size-4" aria-hidden />
        <span>
          {paidInFull ? "Paid in full and closed on " : "Settled and closed on "}
          {formatShortDate(loan.closedOn ?? "")} · nothing left to pay
        </span>
      </p>
      {closing !== undefined && !paidInFull ? (
        <p className="text-body-sm text-ink-secondary">
          Paid to close <Money value={parse(closing.amountMinor)} />
          {waived !== null && waived > 0n ? (
            <>
              {" "}
              · Waived by the lender <Money value={waived} />
            </>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}

function LoanCard({
  loan,
  canOperate,
  liabilityOwnerName,
  onRecordPayment,
  onSettle,
  onVoidPayment,
}: {
  loan: VehicleLoanResponse;
  canOperate: boolean;
  liabilityOwnerName: string | undefined;
  onRecordPayment: () => void;
  onSettle: () => void;
  onVoidPayment: (payment: LoanPaymentResponse) => void;
}) {
  const api = useApi();
  const paymentsQuery = useQuery({
    queryKey: loanPaymentsKey(loan.id),
    queryFn: () => api.get<LoanPaymentResponse[]>(`/api/vehicle-loan/${loan.id}/payment`),
  });
  const paymentsState = useQueryState(paymentsQuery);
  // Newest first on screen; the read is oldest first.
  const payments = [...(paymentsQuery.data ?? [])].reverse();
  const open = loan.closedOn === null;
  // The server never closes a loan by itself: one paid off by its own
  // instalments stays open at Rs 0 until someone closes it.
  const fullyPaid = open && parse(loan.remainingToPayMinor) === 0n;
  const closing = payments.find((p) => p.isSettlement && p.voidedAt === null);
  // INV-36: on a closed loan only the closing payment can be undone — every
  // earlier payment fed into its split, so they come after it, in order.
  const canVoidRow = (payment: LoanPaymentResponse): boolean =>
    canOperate && (open || payment.id === closing?.id);

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-4">
        <p className="min-w-0 text-body font-medium break-words text-ink-primary">{loan.lender}</p>
        <Badge variant={open ? "brand" : "neutral"} className="shrink-0">
          {open ? "Open" : "Closed"}
        </Badge>
      </div>
      {fullyPaid ? (
        <p className="flex items-center gap-1 text-body-sm text-good-ink">
          <CircleCheck className="size-4" aria-hidden />
          <span>Paid in full · nothing left to pay</span>
        </p>
      ) : open ? (
        <>
          <div>
            <p className="text-label text-ink-secondary">Remaining to pay</p>
            <p className="text-title">
              <Money value={parse(loan.remainingToPayMinor)} />
            </p>
          </div>
          <BehindBy loan={loan} />
        </>
      ) : (
        <ClosedSummary loan={loan} closing={closing} />
      )}
      <p className="text-caption text-ink-muted">
        {loan.monthlyPaymentMinor !== null ? (
          <>
            <Money value={parse(loan.monthlyPaymentMinor)} /> a month ·{" "}
          </>
        ) : null}
        {loan.termMonths} months from {formatShortDate(loan.startedOn)}
        {loan.liabilityOwnerUserId !== null
          ? ` · in ${liabilityOwnerName ?? "an owner"}'s name`
          : ""}
      </p>
      {fullyPaid && canOperate ? (
        <Button variant="outline" onClick={onSettle}>
          Close the loan
        </Button>
      ) : open && canOperate ? (
        // ≥ 16px apart: Settle and close ends the loan, so it is kept clear of the everyday action.
        <div className="flex flex-col gap-4">
          <Button onClick={onRecordPayment}>Record a payment</Button>
          <Button variant="outline" onClick={onSettle}>
            Settle and close
          </Button>
        </div>
      ) : null}
      {paymentsState.kind === "error" ? (
        <QueryStateFailure
          error={paymentsState.error}
          retry={paymentsState.retry}
          of="this loan's payments"
        />
      ) : paymentsState.kind === "pending" ? (
        <p className="text-body-sm text-ink-muted">Loading payments…</p>
      ) : payments.length > 0 ? (
        <Section
          title="Payments"
          count={payments.length}
          items={payments.map((payment) => (
            <PaymentRow
              key={payment.id}
              payment={payment}
              canVoid={canVoidRow(payment)}
              onVoid={() => onVoidPayment(payment)}
            />
          ))}
        />
      ) : null}
    </Card>
  );
}

/**
 * F-12.4 (UI §7.12, M-41): "what is left, and am I behind" on the vehicle's
 * own overview. The caller renders this only under `viewReports` — the gate
 * `GET /api/vehicle/{id}/loan` itself uses (W-70: the manager pays it, so he
 * sees it). Paying, settling and voiding are `dailyOperations`, checked here
 * per action against the same matrix the Worker enforces; absent, never
 * disabled (M-22). Every figure comes from the read — nothing about money is
 * computed in the client.
 */
export function VehicleLoanSection({ vehicleId, today }: VehicleLoanSectionProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const session = queryClient.getQueryData<SessionResponse>(["session"]);
  const role = session !== undefined ? resolveSelectedMembership(session)?.role : undefined;
  const canOperate = role !== undefined && can(role, "dailyOperations");

  // Ids, not snapshots: a refusal refetches the loan read, and each sheet
  // must follow that refetch rather than keep showing the loan as it was
  // when the sheet opened (GAP-238 review 3).
  const [payingLoanId, setPayingLoanId] = useState<string | null>(null);
  const [settlingLoanId, setSettlingLoanId] = useState<string | null>(null);
  const [voiding, setVoiding] = useState<{
    loanId: string;
    payment: LoanPaymentResponse;
  } | null>(null);

  const loansQuery = useQuery({
    queryKey: vehicleLoansKey(vehicleId),
    queryFn: () => api.get<VehicleLoanResponse[]>(`/api/vehicle/${vehicleId}/loan`),
  });
  const loansState = useQueryState(loansQuery);
  // Open loans first, then the read's own newest-started-first order.
  const allLoans = loansQuery.data ?? [];
  const loans = [
    ...allLoans.filter((loan) => loan.closedOn === null),
    ...allLoans.filter((loan) => loan.closedOn !== null),
  ];

  const loanById = (id: string | null | undefined): VehicleLoanResponse | null =>
    id == null ? null : (allLoans.find((loan) => loan.id === id) ?? null);
  const payingLoan = loanById(payingLoanId);
  const settlingLoan = loanById(settlingLoanId);
  const voidingLoan = loanById(voiding?.loanId);

  const anyInOwnersName = loans.some((loan) => loan.liabilityOwnerUserId !== null);
  const membersQuery = useQuery({
    queryKey: ["business-member"],
    queryFn: () => api.get<BusinessMemberResponse[]>("/api/business-member"),
    enabled: anyInOwnersName && canOperate,
  });
  // Only a name for "in Nimal's name" — a failed read degrades to "an
  // owner", and says so, rather than blocking the figures.
  const membersState = useQueryState(membersQuery);
  const nameOf = (userId: string | null): string | undefined => {
    if (userId === null) return undefined;
    return membersQuery.data?.find((m) => m.userId === userId)?.displayName ?? undefined;
  };

  if (loansState.kind === "error") {
    return (
      <QueryStateFailure
        error={loansState.error}
        retry={loansState.retry}
        of="this vehicle's loan"
      />
    );
  }
  if (loansState.kind === "pending") {
    return <p className="text-body-sm text-ink-muted">Loading this vehicle's loan…</p>;
  }
  if (loans.length === 0) return null;

  return (
    <>
      {membersState.kind === "error" ? (
        <QueryStateFailure
          error={membersState.error}
          retry={membersState.retry}
          of="the owner names on this loan"
        />
      ) : null}
      <Section
        title={loans.length === 1 ? "Loan" : "Loans"}
        count={loans.length}
        items={loans.map((loan) => (
          <LoanCard
            key={loan.id}
            loan={loan}
            canOperate={canOperate}
            liabilityOwnerName={nameOf(loan.liabilityOwnerUserId)}
            onRecordPayment={() => setPayingLoanId(loan.id)}
            onSettle={() => setSettlingLoanId(loan.id)}
            onVoidPayment={(payment) => setVoiding({ loanId: loan.id, payment })}
          />
        ))}
      />
      {canOperate ? (
        <>
          <RecordLoanPaymentSheet
            open={payingLoanId !== null}
            onOpenChange={(open) => {
              if (!open) setPayingLoanId(null);
            }}
            vehicleId={vehicleId}
            loan={payingLoan}
            liabilityOwnerName={nameOf(payingLoan?.liabilityOwnerUserId ?? null)}
            today={today}
            onSettleInstead={() => {
              setSettlingLoanId(payingLoanId);
              setPayingLoanId(null);
            }}
          />
          <SettleVehicleLoanSheet
            open={settlingLoanId !== null}
            onOpenChange={(open) => {
              if (!open) setSettlingLoanId(null);
            }}
            vehicleId={vehicleId}
            loan={settlingLoan}
            today={today}
          />
          <VoidLoanPaymentSheet
            open={voiding !== null}
            onOpenChange={(open) => {
              if (!open) setVoiding(null);
            }}
            vehicleId={vehicleId}
            loan={voidingLoan}
            payment={voiding?.payment ?? null}
            liabilityOwnerName={nameOf(voidingLoan?.liabilityOwnerUserId ?? null)}
          />
        </>
      ) : null}
    </>
  );
}

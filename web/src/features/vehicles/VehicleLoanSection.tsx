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
      <div className={voided ? "line-through" : undefined}>
        <p className="text-body text-ink-primary">
          <Money value={parse(payment.amountMinor)} />
        </p>
        <p className="text-caption text-ink-muted">
          {formatShortDate(payment.paidOn)}
          {payment.isSettlement ? " · Settled and closed" : ""}
        </p>
        {payment.isSettlement && waived > 0n ? (
          <p className="text-caption text-ink-muted">
            Waived by the lender <Money value={waived} />
          </p>
        ) : null}
        {voided ? (
          <p className="text-caption text-ink-muted">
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

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-4">
        <p className="text-body font-medium text-ink-primary">{loan.lender}</p>
        <Badge variant={open ? "brand" : "neutral"}>{open ? "Open" : "Closed"}</Badge>
      </div>
      <div>
        <p className="text-label text-ink-secondary">Remaining to pay</p>
        <p className="text-title">
          <Money value={parse(loan.remainingToPayMinor)} />
        </p>
      </div>
      {open ? (
        <BehindBy loan={loan} />
      ) : (
        <p className="text-body-sm text-ink-secondary">
          Closed on {formatShortDate(loan.closedOn ?? "")}
        </p>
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
      {open && canOperate ? (
        <div className="flex flex-col gap-2">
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
      ) : null}
      {payments.length > 0 ? (
        <Section
          title="Payments"
          count={payments.length}
          items={payments.map((payment) => (
            <PaymentRow
              key={payment.id}
              payment={payment}
              canVoid={canOperate}
              onVoid={() => onVoidPayment(payment)}
            />
          ))}
        />
      ) : null}
    </Card>
  );
}

/**
 * F-12.4 (UI §7.12, M-40): "what is left, and am I behind" on the vehicle's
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

  const [payingLoan, setPayingLoan] = useState<VehicleLoanResponse | null>(null);
  const [settlingLoan, setSettlingLoan] = useState<VehicleLoanResponse | null>(null);
  const [voiding, setVoiding] = useState<{ loanId: string; payment: LoanPaymentResponse } | null>(
    null,
  );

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
        title="Loan"
        count={loans.length}
        items={loans.map((loan) => (
          <LoanCard
            key={loan.id}
            loan={loan}
            canOperate={canOperate}
            liabilityOwnerName={nameOf(loan.liabilityOwnerUserId)}
            onRecordPayment={() => setPayingLoan(loan)}
            onSettle={() => setSettlingLoan(loan)}
            onVoidPayment={(payment) => setVoiding({ loanId: loan.id, payment })}
          />
        ))}
      />
      {canOperate ? (
        <>
          <RecordLoanPaymentSheet
            open={payingLoan !== null}
            onOpenChange={(open) => {
              if (!open) setPayingLoan(null);
            }}
            vehicleId={vehicleId}
            loan={payingLoan}
            liabilityOwnerName={nameOf(payingLoan?.liabilityOwnerUserId ?? null)}
            today={today}
            onSettleInstead={() => {
              setSettlingLoan(payingLoan);
              setPayingLoan(null);
            }}
          />
          <SettleVehicleLoanSheet
            open={settlingLoan !== null}
            onOpenChange={(open) => {
              if (!open) setSettlingLoan(null);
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
            loanId={voiding?.loanId ?? ""}
            payment={voiding?.payment ?? null}
          />
        </>
      ) : null}
    </>
  );
}

import { parseDueAmounts, splitAcrossDues, toWire } from "@fleetsettle/shared";
import type { LeaseObligationRow, PaymentResponse } from "@fleetsettle/shared/schemas";

export interface PaymentBody {
  amountMinor: string;
  occurredOn: string;
  requestKey: string;
}

/** A customer's due of Rs 7, in full. */
export const dueOf = (
  id: string,
  dueOn: string,
  over: Partial<LeaseObligationRow> = {},
): LeaseObligationRow => ({
  id,
  kind: "rent",
  dueOn,
  effectiveDueOn: dueOn,
  amountMinor: "700",
  settledMinor: "0",
  waivedMinor: "0",
  writtenOffMinor: "0",
  status: "pending",
  ...over,
});

/**
 * One customer's dues and payments, kept as the real server keeps them: one
 * payment to a repeat key, split by the same function, and a repeat answered
 * with what the first one settled. For the sheet's own tests and the browser's.
 */
export function paymentsServer(owed: LeaseObligationRow[]) {
  let rows = owed;
  const payments = new Map<string, { body: PaymentBody; paid: { id: string; take: string }[] }>();

  const answer = ({ body, paid }: { body: PaymentBody; paid: { id: string; take: string }[] }) => ({
    id: body.requestKey,
    amountMinor: body.amountMinor,
    occurredOn: body.occurredOn,
    allocations: paid.flatMap(({ id, take }) =>
      rows
        .filter((row) => row.id === id)
        .map(({ kind, dueOn, status }) => ({
          obligationId: id,
          amountMinor: take,
          kind,
          dueOn,
          status,
        })),
    ),
    unallocatedMinor: paid
      .reduce((left, { take }) => left - BigInt(take), BigInt(body.amountMinor))
      .toString(),
  });

  return {
    /** How many payments are recorded. */
    recorded: () => payments.size,
    /** The open dues, as `GET /api/customer/:id/obligation` lists them. */
    open: () => rows.filter(({ status }) => status === "pending" || status === "part_paid"),
    /** Somebody else's doing. */
    change: (to: (rows: LeaseObligationRow[]) => LeaseObligationRow[]) => {
      rows = to(rows);
    },
    /** `null`: the key is for a payment with other details, which the real one refuses. */
    pay: (body: PaymentBody): PaymentResponse | null => {
      const known = payments.get(body.requestKey);
      if (known !== undefined) {
        const isSame =
          known.body.amountMinor === body.amountMinor && known.body.occurredOn === body.occurredOn;
        return isSame ? answer(known) : null;
      }
      const { shares } = splitAcrossDues(
        BigInt(body.amountMinor),
        rows.map((row) => ({ ...parseDueAmounts(row), id: row.id })),
      );
      rows = rows.map((row) => {
        const share = shares.find(({ due }) => due.id === row.id);
        return share === undefined
          ? row
          : { ...row, settledMinor: share.newSettledMinor.toString(), status: share.status };
      });
      const payment = {
        body,
        paid: shares.map(({ due, takeMinor }) => ({ id: due.id, take: toWire(takeMinor) })),
      };
      payments.set(body.requestKey, payment);
      return answer(payment);
    },
  };
}

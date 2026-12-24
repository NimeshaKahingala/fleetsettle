import type { LoanPaymentExceedsRemainingDetails } from "@fleetsettle/shared";
import { ApiError } from "../../lib/api.js";

/** What the person was doing when the server refused — the same code reads differently for each. */
export type LoanAction = "record-loan" | "record-payment" | "settle" | "void";

/**
 * UI §7.12: the server is the only place each loan rule is checked, and these
 * are the refusals it actually sends (`api/src/errors/app-error.ts`,
 * `api/src/validation.ts`). Each gets the one plain sentence a person needs
 * instead of the wire text — which carries field names ("paidOn cannot be in
 * the future") or a generic "Request failed validation".
 *
 * `LOAN_PAYMENT_EXCEEDS_REMAINING` is not here: its sentence quotes the
 * server's own figure, so each sheet renders it beside its own action.
 */
export function loanRefusalMessage(error: unknown, action: LoanAction): string {
  if (!(error instanceof ApiError)) {
    // No answer from the server at all — a dropped connection, never wire
    // text such as "Failed to fetch". Worded as QueryState's own failed-read
    // message is, plus what a person needs to know about a write: it did not land.
    return "Couldn't reach the server, so nothing was saved. Check your connection and try again.";
  }
  // Not a switch: every other code keeps the server's own message, and an
  // exhaustive switch over the whole ErrorCode union would only list them.
  const code = error.code;
  if (code === "LOAN_CLOSED") {
    return "This loan is already settled and closed, so nothing more can be recorded against it.";
  }
  if (code === "LOAN_PAYMENT_ALREADY_VOIDED") return "This payment has already been voided.";
  if (code === "VOID_BLOCKED" && action === "void") {
    return "This loan is settled and closed. Void its closing payment first, then this one.";
  }
  if (code === "PERIOD_CLOSED") {
    return action === "void"
      ? "This payment's month is already closed, so it can't be voided. Closed months stay as they are."
      : "There is no open month to record this in yet. Once the next month is open, try again.";
  }
  if (code === "VALIDATION_ERROR") {
    // `assertNotFutureBusinessDate`'s own wording — the sheet's date check
    // normally catches this first; this covers a device clock ahead of the
    // business's own today.
    if (error.message.endsWith("cannot be in the future")) return "The date can't be after today.";
    return "Something in this form wasn't accepted. Check each entry and try again.";
  }
  return error.message;
}

/**
 * The refusals that mean the client's copy of the loan is out of date —
 * someone else paid, settled or voided in the meantime. The sheet refetches
 * on these, so the card behind it stops offering what was just refused.
 */
export function isStaleLoanRefusal(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.code === "LOAN_CLOSED" ||
      error.code === "LOAN_PAYMENT_EXCEEDS_REMAINING" ||
      error.code === "LOAN_PAYMENT_ALREADY_VOIDED" ||
      error.code === "VOID_BLOCKED")
  );
}

/** `LOAN_PAYMENT_EXCEEDS_REMAINING`'s figure, as the server sent it — `null` for any other error. */
export function exceedsRemainingFigure(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.code !== "LOAN_PAYMENT_EXCEEDS_REMAINING") return null;
  const details = error.details as Partial<LoanPaymentExceedsRemainingDetails> | undefined;
  return typeof details?.remainingToPayMinor === "string" ? details.remainingToPayMinor : null;
}

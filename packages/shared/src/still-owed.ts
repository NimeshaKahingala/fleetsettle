/**
 * What is still owed on a due, and how a sum of money covers several
 * (UC §6.5). The Worker saves with these and the client previews with them, so
 * what a person is shown before a payment and what is recorded are one
 * calculation (GAP-263).
 */
import { parse, type Minor } from "./money.js";

export interface DueAmounts {
  amountMinor: bigint;
  settledMinor: bigint;
  waivedMinor: bigint;
  writtenOffMinor: bigint;
}

/** The four figures as the wire carries them. All four are required: a response without one must not compile. */
export type DueAmountsWire = { [K in keyof DueAmounts]: string };

export function parseDueAmounts(due: DueAmountsWire): DueAmounts {
  return {
    amountMinor: parse(due.amountMinor),
    settledMinor: parse(due.settledMinor),
    waivedMinor: parse(due.waivedMinor),
    writtenOffMinor: parse(due.writtenOffMinor),
  };
}

/**
 * The amount less what was settled, waived and written off. INV-14 keeps a
 * waiver and a write-off in separate buckets, but neither can be collected any
 * more (GAP-203/H-1/D2).
 */
export function stillOwed(due: DueAmounts): Minor {
  return (due.amountMinor - due.settledMinor - due.waivedMinor - due.writtenOffMinor) as Minor;
}

/** `stillOwed` for a due as the wire carries it. */
export const stillOwedOnWire = (due: DueAmountsWire): Minor => stillOwed(parseDueAmounts(due));

export type DueStatus = "pending" | "part_paid" | "paid" | "waived" | "written_off";

/**
 * `obligation.status`, computed the same way everywhere it changes
 * (adjustments, offsets, write-offs, and any future settle path) — one
 * function so the callers can never quietly disagree with each other.
 *
 * `settled_minor + waived_minor + written_off_minor <= amount_minor` is
 * DM §10.1's own CHECK. Fully settled in cash wins the 'paid' label even if
 * an earlier partial waiver or write-off also touched this obligation;
 * short of that, reaching the full amount reads as 'written_off' whenever a
 * write-off contributed to it (GAP-203/H-1/D2 — a write-off is a distinct,
 * more severe fact than a waiver, "he'll never pay the last bit" rather
 * than a discount chosen, and `recordWriteOff` already gave it this same
 * precedence unconditionally before write-offs could be partial), otherwise
 * 'waived'. `writtenOffMinor` defaults to 0 so every pre-existing call site
 * (none of which has ever touched a write-off) is unchanged.
 */
export function computeObligationStatus(
  amountMinor: bigint,
  settledMinor: bigint,
  waivedMinor: bigint,
  writtenOffMinor: bigint = 0n,
): DueStatus {
  if (settledMinor >= amountMinor) return "paid";
  if (settledMinor + waivedMinor + writtenOffMinor >= amountMinor) {
    return writtenOffMinor > 0n ? "written_off" : "waived";
  }
  if (settledMinor > 0n || waivedMinor > 0n || writtenOffMinor > 0n) return "part_paid";
  return "pending";
}

export interface DueShare<T> {
  due: T;
  takeMinor: Minor;
  /** The due's settled total once this share is on it. */
  newSettledMinor: bigint;
  /** Its status then. `part_paid` means something is still owed on it. */
  status: DueStatus;
}

/**
 * Covers the dues in the order given, each up to what is still owed on it, and
 * returns whatever is left over. It never sorts: both edges read the dues from
 * one query, oldest first with the id breaking a tie (M-6).
 */
export function splitAcrossDues<T extends DueAmounts>(
  amountMinor: bigint,
  dues: readonly T[],
): { shares: DueShare<T>[]; leftMinor: Minor } {
  const shares: DueShare<T>[] = [];
  let left = amountMinor;
  for (const due of dues) {
    if (left <= 0n) break;
    const owed = stillOwed(due);
    if (owed <= 0n) continue;

    const take = left < owed ? left : owed;
    const newSettledMinor = due.settledMinor + take;
    shares.push({
      due,
      takeMinor: take as Minor,
      newSettledMinor,
      status: computeObligationStatus(
        due.amountMinor,
        newSettledMinor,
        due.waivedMinor,
        due.writtenOffMinor,
      ),
    });
    left -= take;
  }
  return { shares, leftMinor: left as Minor };
}

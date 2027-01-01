import type { LeaseObligationRow, WriteOffRequest } from "@fleetsettle/shared/schemas";
import { useMutationState } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";
import { NoAnswerError } from "../../lib/api.js";
import { asItIsNow } from "../../lib/asItIsNow.js";
import { isDialogOpen, subscribeToPage } from "../../lib/entryOnScreen.js";
import type { HeldRequest } from "../../lib/useEntryMutation.js";
import { OPEN_OBLIGATION_STATUSES } from "../../lib/obligationStatusLabel.js";
import { useKeptWhile } from "../../lib/useKeptWhile.js";

/** `WriteOffObligationSheet`'s own kind of entry. */
export const WRITE_OFF_DUE = "write-off-due";

export const isOwed = ({ status }: LeaseObligationRow): boolean =>
  OPEN_OBLIGATION_STATUSES.has(status);

const NOT_OWED = "That due is no longer owed, so there is nothing to write off.";
const OWN_SAVED = "Your write-off was saved. Nothing more is owed on that due.";
const OWN_IN_DOUBT =
  "That due is no longer owed. The write-off you sent may have been saved: check the due before writing off anything else.";

const subscribeToNothing = () => () => undefined;

/**
 * GAP-321: a due is written off as the list has it now, not as it was tapped,
 * and the sheet closes when it is no longer owed. While the person's own save
 * is on its way that is most likely their own doing, so the sheet stays as it
 * is until the answer.
 *
 * `words` say why it closed, for a line that is always in the page: a screen
 * reader is told of words put into one, once, but not from under a sheet.
 */
export function useDueBeingWrittenOff(
  open: boolean,
  close: () => void,
  tapped: LeaseObligationRow | null,
  dues: LeaseObligationRow[] | undefined,
): { due: LeaseObligationRow | null; words: string | null } {
  const sends = useMutationState({
    filters: { mutationKey: ["entry", WRITE_OFF_DUE] },
    select: ({ state: { status, error, variables } }) => ({
      status,
      error,
      dueId: (
        (variables as { request: HeldRequest } | undefined)?.request.body as
          WriteOffRequest | undefined
      )?.obligationId,
    }),
  });
  const own = sends.filter(({ dueId }) => tapped !== null && dueId === tapped.id).at(-1);
  const sending = own?.status === "pending";
  const due = useKeptWhile(sending, asItIsNow(tapped, dues, "id"));

  // An older save of a due that was owed again since is not what closed this.
  const [sentWhileOpen, setSentWhileOpen] = useState(false);
  if (sentWhileOpen ? !open : open && sending) setSentWhileOpen(open);

  const [why, setWhy] = useState<string | null>(null);
  const isListed = dues?.some((row) => row.id === due?.id && isOwed(row)) === true;
  if (open && !sending && due !== null && dues !== undefined && !isListed) {
    close();
    setWhy(
      own?.error instanceof NoAnswerError
        ? OWN_IN_DOUBT
        : own?.status === "success" && sentWhileOpen
          ? OWN_SAVED
          : NOT_OWED,
    );
  }

  const covered = useSyncExternalStore(
    why === null ? subscribeToNothing : subscribeToPage,
    isDialogOpen,
  );
  const words = covered ? null : why;
  useEffect(() => {
    if (words === null) return;
    const clear = () => setWhy(null);
    document.addEventListener("click", clear, true);
    return () => document.removeEventListener("click", clear, true);
  }, [words]);
  return { due, words };
}

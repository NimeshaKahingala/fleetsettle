import type { UseMutationResult } from "@tanstack/react-query";
import { useEffect, useState } from "react";

interface LastEntryNoteProps {
  /** The sheet's own `open`. */
  open: boolean;
  mutation: Pick<UseMutationResult, "isPending" | "isSuccess" | "submittedAt">;
}

/**
 * M-56: a money sheet opened again while its last save is still unanswered is
 * empty and cannot save yet, which alone reads as "it was lost, enter it
 * again". This says what became of that entry, until the next one is saved.
 */
export function LastEntryNote({ open, mutation }: LastEntryNoteProps) {
  const { isPending, isSuccess, submittedAt } = mutation;
  const [lastSentAt, setLastSentAt] = useState<number | null>(null);

  useEffect(() => {
    if (open) setLastSentAt(isPending ? submittedAt : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- what was unanswered at the moment of opening
  }, [open]);

  if (lastSentAt !== submittedAt || !(isPending || isSuccess)) return null;
  return (
    <p role="status" className="text-body-sm text-ink-secondary">
      {isPending ? "Your last entry is still being sent." : "Your last entry was saved."}
    </p>
  );
}
